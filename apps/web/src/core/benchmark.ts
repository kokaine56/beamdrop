/**
 * BeamDrop Speed Benchmark
 *
 * Step 1 of the performance plan — a bottleneck finder:
 *
 *  1. "Link speed test": sends N MB of generated data (reused random buffer,
 *     no file reading, no disk writes, no hashing) over a dedicated data
 *     channel. This is the network/SCTP ceiling of the current path.
 *  2. "Full pipeline test": same size but through the real transfer path
 *     (file read → send → receive → storage write → hash). The gap between
 *     the two numbers is the application's overhead.
 *
 * Both sides record the run; results are exposed on window.__bench for the
 * Settings UI and for the automated benchmark harness (scripts/bench.mjs).
 */

import type { BenchStart, BenchReady, BenchResult, PeerMessage } from '@beamdrop/protocol';
import { webrtcManager } from './webrtc';
import { transferEngine } from './transfer';
import { generateUUID } from './crypto';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface BenchRecord {
  testId: string;
  mode: 'link' | 'pipeline';
  role: 'sender' | 'receiver';
  bytes: number;
  chunkSize: number;
  /** sender: wall time from first send() to last send() returned */
  sendMs: number;
  /** receiver: first-byte → last-byte time (0 on sender records) */
  receiveMs: number;
  /** MB/s derived from receiveMs when available, else sendMs */
  mbps: number;
  ts: number;
  browser: string;
  /** Receiver only: accept → first byte (pipeline startup latency) */
  firstByteMs?: number;
}

interface SinkState {
  bytes: number;
  chunkSize: number;
  received: number;
  t0: number;
  channelOpen: boolean;
  started: boolean;
}

interface SourceWaiter {
  resolve: (r: BenchResult) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const STORAGE_KEY = 'beamdrop_bench_results';

function browserLabel(): string {
  const ua = navigator.userAgent;
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/Chrome\//.test(ua)) return /Android/.test(ua) ? 'Chrome Android' : 'Chrome';
  if (/Safari\//.test(ua) && !/Chrome/.test(ua)) return /iPhone|iPad/.test(ua) ? 'Safari iOS' : 'Safari';
  return 'Browser';
}

function makeRandomBuffer(size: number): ArrayBuffer {
  const buf = new ArrayBuffer(size);
  const view = new Uint8Array(buf);
  // crypto.getRandomValues is capped at 64 KiB per call — fill in chunks
  const STEP = 65536;
  for (let off = 0; off < size; off += STEP) {
    crypto.getRandomValues(view.subarray(off, Math.min(off + STEP, size)));
  }
  return buf;
}

// ─── Benchmark ──────────────────────────────────────────────────────────────

class Benchmark {
  private sinks = new Map<string, SinkState>();
  private waiters = new Map<string, SourceWaiter>();
  private results: BenchRecord[] = [];
  private pipelineWaiters = new Map<string, (r: BenchRecord) => void>();

  constructor() {
    this.load();
    if (typeof window !== 'undefined') {
      (window as unknown as { __bench: Benchmark }).__bench = this;
    }
    // Record receiver-side results for pipeline benchmark files.
    transferEngine.onTransferComplete((info) => {
      if (info.direction !== 'receiving') return;
      if (!info.fileName.startsWith('bench-pipeline-')) return;
      this.record({
        testId: info.transferId,
        mode: 'pipeline',
        role: 'receiver',
        bytes: info.bytes,
        chunkSize: 0,
        sendMs: 0,
        receiveMs: Math.round(info.ms),
        mbps: Number(((info.bytes / Math.max(1, info.ms)) * 1000 / (1024 * 1024)).toFixed(2)),
        ts: Date.now(),
        browser: browserLabel(),
        firstByteMs: info.firstByteMs,
      });
    });
  }

  getResults(): BenchRecord[] {
    return [...this.results];
  }

  clearResults(): void {
    this.results = [];
    this.save();
  }

  private record(r: BenchRecord): void {
    this.results.push(r);
    if (this.results.length > 20) this.results = this.results.slice(-20);
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.results));
    } catch {
      // ignore quota errors
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) this.results = JSON.parse(raw) as BenchRecord[];
    } catch {
      this.results = [];
    }
  }

  // ─── Source side: link test ──────────────────────────────────────────

  async runLinkTest(bytes: number, chunkSize?: number): Promise<BenchRecord> {
    const pc = webrtcManager.peerConnection;
    if (!pc || pc.connectionState !== 'connected') {
      throw new Error('Not connected to a peer');
    }
    const maxMsg = pc.sctp?.maxMessageSize || 64 * 1024;
    const payload = Math.min(chunkSize ?? 64 * 1024, Math.max(1024, maxMsg - 4));

    const testId = generateUUID();
    const channel = webrtcManager.createBenchChannel(testId);

    const readyPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Peer did not become ready (10s)')), 10000);
      this.benchReadyWaiters.set(testId, () => {
        clearTimeout(timer);
        resolve();
      });
    });

    // Tell the peer we are about to send; it replies bench_ready once the
    // benchmark channel is open on its side and handlers are attached.
    webrtcManager.sendControlMessage({
      type: 'bench_start',
      testId,
      mode: 'link',
      bytes,
      chunkSize: payload,
    } as unknown as PeerMessage);

    const openPromise = new Promise<void>((resolve) => {
      if (channel.readyState === 'open') resolve();
      else channel.addEventListener('open', () => resolve(), { once: true });
    });

    await Promise.all([readyPromise, openPromise]);

    // Reused random buffer — generated once, sent `count` times (no file I/O)
    const source = makeRandomBuffer(payload);
    const count = Math.ceil(bytes / payload);
    const packet = new Uint8Array(4 + payload);
    new DataView(packet.buffer).setUint32(0, 0, false); // index filled below

    const HIGH = 8 * 1024 * 1024;
    channel.bufferedAmountLowThreshold = 2 * 1024 * 1024;
    let lowResolve: (() => void) | null = null;
    const onLow = () => {
      lowResolve?.();
      lowResolve = null;
    };
    channel.addEventListener('bufferedamountlow', onLow);

    const sendView = new Uint8Array(packet.buffer);
    sendView.set(new Uint8Array(source), 4);

    const t0 = performance.now();
    for (let i = 0; i < count; i++) {
      new DataView(packet.buffer).setUint32(0, i, false);
      if (channel.bufferedAmount > HIGH) {
        await new Promise<void>((resolve) => {
          lowResolve = resolve;
          if (channel.bufferedAmount <= 2 * 1024 * 1024) {
            lowResolve = null;
            resolve();
          }
        });
      }
      channel.send(packet.buffer.slice(0));
    }
    const sendMs = performance.now() - t0;
    channel.removeEventListener('bufferedamountlow', onLow);

    const result = await this.awaitResult(testId, 120000);
    const receiveMs = result.receiveMs;
    const ms = Math.max(1, Math.max(receiveMs, sendMs));
    const mbps = Number(((result.bytes / ms) * 1000 / (1024 * 1024)).toFixed(2));

    const record: BenchRecord = {
      testId,
      mode: 'link',
      role: 'sender',
      bytes: result.bytes,
      chunkSize: payload,
      sendMs: Math.round(sendMs),
      receiveMs: Math.round(receiveMs),
      mbps,
      ts: Date.now(),
      browser: browserLabel(),
    };
    this.record(record);
    this.record({
      ...record,
      role: 'receiver',
      sendMs: 0,
      mbps: Number(((result.bytes / Math.max(1, receiveMs)) * 1000 / (1024 * 1024)).toFixed(2)),
    });
    return record;
  }

  private awaitResult(testId: string, timeoutMs: number): Promise<BenchResult> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(testId);
        reject(new Error('Benchmark timed out waiting for result'));
      }, timeoutMs);
      this.waiters.set(testId, { resolve, reject, timer });
    });
  }

  // ─── Source side: full pipeline test ─────────────────────────────────

  async runPipelineTest(bytes: number): Promise<BenchRecord> {
    const testId = generateUUID();

    // Synthetic file built from a reused random buffer (Blob storage is
    // file-backed in Chromium — no JS-heap blowup).
    const PART = 8 * 1024 * 1024;
    const part = makeRandomBuffer(PART);
    const parts: BlobPart[] = [];
    for (let remaining = bytes; remaining > 0; remaining -= PART) {
      parts.push(part.slice(0, Math.min(PART, remaining)));
    }
    const file = new File(parts, `bench-pipeline-${(bytes / (1024 * 1024)) | 0}MB.bin`, {
      type: 'application/octet-stream',
    });
    parts.length = 0;

    const t0 = performance.now();
    const done = new Promise<BenchRecord>((resolve, reject) => {
      const timeoutMs = Math.max(450000, Math.round((bytes / (8 * 1024 * 1024)) * 1000));
      const timer = setTimeout(() => {
        this.pipelineWaiters.delete(testId);
        reject(new Error(`Pipeline test timed out (${timeoutMs}ms)`));
      }, timeoutMs);
      this.pipelineWaiters.set(testId, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
    });

    await transferEngine.sendFile(file, undefined, {
      benchmarkId: testId,
      skipDownload: true,
      onComplete: () => {
        const wallMs = performance.now() - t0;
        const record: BenchRecord = {
          testId,
          mode: 'pipeline',
          role: 'sender',
          bytes: file.size,
          chunkSize: 0,
          sendMs: Math.round(wallMs),
          receiveMs: 0,
          mbps: Number((file.size / Math.max(1, wallMs) * 1000 / (1024 * 1024)).toFixed(2)),
          ts: Date.now(),
          browser: browserLabel(),
        };
        this.record(record);
        this.pipelineWaiters.get(testId)?.(record);
      },
    });

    return done;
  }

  // ─── Sink side (peer receiving benchmark data) ───────────────────────

  handleBenchStart(msg: BenchStart): void {
    if (msg.mode !== 'link') return;
    const sink: SinkState = {
      bytes: msg.bytes,
      chunkSize: msg.chunkSize,
      received: 0,
      t0: 0,
      channelOpen: false,
      started: false,
    };
    this.sinks.set(msg.testId, sink);
    const channel = webrtcManager.getBenchChannel(msg.testId);
    if (channel?.readyState === 'open') this.maybeSendReady(msg.testId);
  }

  onBenchChannelOpen(testId: string): void {
    const sink = this.sinks.get(testId);
    if (!sink) return;
    sink.channelOpen = true;
    this.maybeSendReady(testId);
  }

  private maybeSendReady(testId: string): void {
    const sink = this.sinks.get(testId);
    if (!sink || sink.started) return;
    sink.started = true;
    webrtcManager.sendControlMessage({
      type: 'bench_ready',
      testId,
    } as unknown as PeerMessage);
  }

  onBenchMessage(testId: string, data: unknown): void {
    const sink = this.sinks.get(testId);
    if (!sink) return;
    if (!(data instanceof ArrayBuffer)) return;
    if (sink.t0 === 0) sink.t0 = performance.now();
    sink.received += data.byteLength;
    if (sink.received >= sink.bytes) {
      const receiveMs = performance.now() - sink.t0;
      webrtcManager.sendControlMessage({
        type: 'bench_result',
        testId,
        bytes: sink.received,
        receiveMs,
      } as unknown as PeerMessage);
      this.record({
        testId,
        mode: 'link',
        role: 'receiver',
        bytes: sink.received,
        chunkSize: sink.chunkSize,
        sendMs: 0,
        receiveMs: Math.round(receiveMs),
        mbps: Number((sink.received / Math.max(1, receiveMs) * 1000 / (1024 * 1024)).toFixed(2)),
        ts: Date.now(),
        browser: browserLabel(),
      });
      this.sinks.delete(testId);
    }
  }

  // ─── Control messages ────────────────────────────────────────────────

  private benchReadyWaiters = new Map<string, () => void>();

  handleBenchReady(msg: BenchReady): void {
    const cb = this.benchReadyWaiters.get(msg.testId);
    if (cb) {
      this.benchReadyWaiters.delete(msg.testId);
      cb();
    }
  }

  handleBenchResult(msg: BenchResult): void {
    const waiter = this.waiters.get(msg.testId);
    if (waiter) {
      this.waiters.delete(msg.testId);
      clearTimeout(waiter.timer);
      waiter.resolve(msg);
    }
  }

  reset(): void {
    for (const w of this.waiters.values()) {
      clearTimeout(w.timer);
      w.reject(new Error('Session reset'));
    }
    this.waiters.clear();
    this.sinks.clear();
    this.benchReadyWaiters.clear();
    for (const w of this.pipelineWaiters.values()) void w;
    this.pipelineWaiters.clear();
  }
}

export const benchmark = new Benchmark();
