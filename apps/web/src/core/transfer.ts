/**
 * BeamDrop Transfer Engine
 *
 * Send path (speed-optimized):
 *  - Data channels are pre-created at offer time (saves one RTT after accept)
 *  - File is read in large blocks by a worker; one block is precomputed while
 *    the previous one streams (credit-based flow control, a few batches deep)
 *  - Packetized batches reach the main thread zero-copy (transferable
 *    ArrayBuffers) and are striped over 2 unordered channels with watermark
 *    backpressure; per payload there is exactly one copy (block → packet)
 *  - Optional SHA-256 is computed in the worker while reading, off the main
 *    thread; the digest rides on file_complete and the peer confirms with
 *    file_verified
 *
 * Receive path:
 *  - Chunks are batched (≥1 MiB or 25 ms) and handed to a worker that writes
 *    them index-addressed into an OPFS file via sync access handles — zero
 *    payload copy on the main thread, heap stays flat for any file size
 *  - SHA-256 is computed inline while chunks are contiguous; a single
 *    read-back pass covers pathological reorder windows
 *  - Fallback (no OPFS / worker): in-memory assembly, same as legacy path
 *
 * Also: progress tracking (speed, ETA), pause/cancel, concurrent queue
 * (max 3), integrity verification, benchmark integration.
 */

import {
  DEFAULT_CHUNK_SIZE,
  FALLBACK_CHUNK_SIZE,
  MAX_CONCURRENT_TRANSFERS,
  BACKPRESSURE_HIGH_WATER,
  BACKPRESSURE_LOW_WATER,
  SPEED_BACKPRESSURE_HIGH,
  SPEED_BACKPRESSURE_LOW,
  NORMAL_BLOCK_SIZE,
  SPEED_BLOCK_SIZE,
  RECEIVER_BATCH_BYTES,
  RECEIVER_BATCH_MS,
  HASH_MAX_BYTES,
  VERIFY_TIMEOUT_MS,
  TUNED_CHUNK_STORAGE_KEY,
} from '@beamdrop/protocol';
import type { FileOffer, FileAccept, FileComplete, PeerMessage } from '@beamdrop/protocol';
import { webrtcManager } from './webrtc';
import { generateUUID } from './crypto';
import { useTimelineStore } from '../stores/timeline-store';
import { useAppStore } from '../stores/app-store';
import { metrics } from './metrics';
import { createSHA256 } from 'hash-wasm';
import { getOpfsDir, getOpfsFile } from './opfs';
import { formatBytes } from './format';
import type { SenderInMsg, SenderOutMsg, ReceiverInMsg, ReceiverOutMsg } from './workers/messages';

// ─── Benchmark knobs (scripts/bench.mjs; absent keys = production defaults) ─

/** "high,low" in MiB — overrides watermark backpressure for bench sweeps. */
const BENCH_BP_KEY = 'beamdrop_bp';
/** 1–4 — overrides the striped file-channel count for bench sweeps. */
const BENCH_CHANNELS_KEY = 'beamdrop_file_channels';
/** 1–8 — overrides the initial sender-worker credit window for bench sweeps. */
const BENCH_CREDITS_KEY = 'beamdrop_credits';
/** ms — overrides the progress UI-update throttle for bench sweeps (test render cost). */
const BENCH_UI_KEY = 'beamdrop_uiupdates';
const UI_UPDATE_DEFAULT_MS = 750;

// ─── Types ──────────────────────────────────────────────────────────────────

export interface SendOptions {
  /** Benchmark run id (Settings → Advanced speed tests) */
  benchmarkId?: string;
  /** Skip auto-download (used by the full pipeline test) */
  skipDownload?: boolean;
  /** Called once the sender-side transfer finishes (verified or fallback) */
  onComplete?: () => void;
}

export interface TransferCompletionInfo {
  transferId: string;
  direction: 'sending' | 'receiving';
  fileName: string;
  bytes: number;
  sha256?: string;
  verified?: boolean;
  ms: number;
  /** Receiver only: accept → first data byte (pipeline startup latency). */
  firstByteMs?: number;
}

export type ReceiveMode = 'memory' | 'worker-pending' | 'worker';

export interface ActiveTransfer {
  transferId: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  chunkSize: number;
  totalChunks: number;
  direction: 'sending' | 'receiving';
  state: 'offered' | 'accepted' | 'transferring' | 'paused' | 'verifying' | 'completed' | 'cancelled' | 'failed';

  // Progress
  chunksTransferred: number;
  bytesTransferred: number;
  startTime: number;
  speed: number;
  eta: number;
  lastUiUpdate?: number;
  completeReceived?: boolean;

  // Integrity
  hashExpected?: boolean;
  sha256?: string;
  localSha256?: string;
  remoteSha256?: string;

  // Send-side
  file?: File;
  opts?: SendOptions;
  verifyTimer?: ReturnType<typeof setTimeout>;
  streamSettle?: () => void;

  // Receive-side
  chunks: ArrayBuffer[];
  receiveMode?: ReceiveMode;
  opfsName?: string;
  batch: { packets: ArrayBuffer[]; bytes: number; timer: ReturnType<typeof setTimeout> | null };
  finalizing?: boolean;
  lastWriteMs?: number;
  lastWroteBytes?: number;
  lastReadMs?: number;
  lastHashMs?: number;
  lastCreditWaitMs?: number;
  /** Receiver: ms from accept to first data byte. */
  ttfbMs?: number;
  startError?: string;
  failReason?: string;

  // Folder
  isFolder: boolean;
  relativePath?: string;
}

interface WorkerReadyWaiter {
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Above this size the in-memory receive fallback is refused (heap budget). */
/** Hard ceiling for buffering a file in memory when the worker is unusable. */
const MEMORY_FALLBACK_MAX_BYTES = 256 * 1024 * 1024;
/**
 * Files at or below this size are buffered on the main thread instead of the
 * OPFS worker: per-file sync-handle/open/flush costs dwarf streaming time for
 * tiny files, and the buffer stays tiny and bounded.
 */
const MEMORY_MODE_MAX_BYTES = 4 * 1024 * 1024;

// ─── Transfer Engine ────────────────────────────────────────────────────────

class TransferEngine {
  private active = new Map<string, ActiveTransfer>();
  private queue: Array<{ file: File; relativePath?: string; opts?: SendOptions }> = [];
  private sending = 0;
  private completeListeners = new Set<(info: TransferCompletionInfo) => void>();

  // Worker singletons (lazily created; feature-detected on first use)
  private senderWorker: Worker | null = null;
  private senderWorkerFailed = false;
  private senderHandlers = new Map<string, (msg: SenderOutMsg) => void>();

  private receiverWorker: Worker | null = null;
  private receiverWorkerFailed = false;
  private receiverHandlers = new Map<string, (msg: ReceiverOutMsg) => void>();
  private receiverReadyWaiters = new Map<string, WorkerReadyWaiter>();

  /** Bytes queued on the main thread for the receiver worker (metrics). */
  private queuedBytes = 0;

  /** Subscribe to transfer completion events (used by the benchmark harness). */
  onTransferComplete(cb: (info: TransferCompletionInfo) => void): () => void {
    this.completeListeners.add(cb);
    return () => this.completeListeners.delete(cb);
  }

  private emitComplete(info: TransferCompletionInfo): void {
    for (const cb of this.completeListeners) {
      try {
        cb(info);
      } catch (err) {
        console.error('[Transfer] completion listener error:', err);
      }
    }
  }

  // ─── Settings helpers ───────────────────────────────────────────────

  private speedMode(): boolean {
    return useAppStore.getState().settings.speedMode !== false;
  }

  private shouldHash(fileSize: number): boolean {
    const s = useAppStore.getState().settings;
    if (!s.enableHash) return false;
    if (s.speedMode !== false && fileSize > HASH_MAX_BYTES) return false;
    return true;
  }

  private watermarks(): { high: number; low: number } {
    const base = this.speedMode()
      ? { high: SPEED_BACKPRESSURE_HIGH, low: SPEED_BACKPRESSURE_LOW }
      : { high: BACKPRESSURE_HIGH_WATER, low: BACKPRESSURE_LOW_WATER };
    try {
      const raw = localStorage.getItem(BENCH_BP_KEY);
      if (raw) {
        const [h, l] = raw.split(',').map((v) => Number(v) * 1024 * 1024);
        if (Number.isFinite(h) && h >= 512 * 1024 && h <= 128 * 1024 * 1024) {
          const low = Number.isFinite(l) && l >= 64 * 1024 && l < h ? l : Math.round(h / 4);
          return { high: Math.round(h), low };
        }
      }
    } catch {
      // ignore — localStorage unavailable
    }
    return base;
  }

  /** Striped file-channel count: production default 3, bench-tunable 1–4. */
  private fileChannelCount(): number {
    try {
      const n = Number(localStorage.getItem(BENCH_CHANNELS_KEY));
      if (Number.isFinite(n) && n >= 1 && n <= 4) return Math.floor(n);
    } catch {
      // ignore
    }
    return 3;
  }

  /** Initial sender-worker credits: production default 4, bench-tunable 1–8. */
  private initialCredits(): number {
    try {
      const n = Number(localStorage.getItem(BENCH_CREDITS_KEY));
      if (Number.isFinite(n) && n >= 1 && n <= 8) return Math.floor(n);
    } catch {
      // ignore
    }
    return 4;
  }

  private blockTarget(): number {
    return this.speedMode() ? SPEED_BLOCK_SIZE : NORMAL_BLOCK_SIZE;
  }

  /**
   * Message size (incl. 4-byte header) for new transfers: 64 KiB interop-safe
   * default, overridable by the benchmark-tuned size for this browser pair,
   * always clamped to the SCTP max message size.
   */
  private pickMessageSize(): number {
    const maxMsg = webrtcManager.peerConnection?.sctp?.maxMessageSize;
    const limit = maxMsg && maxMsg > 0 ? maxMsg : FALLBACK_CHUNK_SIZE;
    let messageSize = Math.min(DEFAULT_CHUNK_SIZE, limit);
    try {
      const tuned = Number(localStorage.getItem(TUNED_CHUNK_STORAGE_KEY));
      if (Number.isFinite(tuned) && tuned >= 4096 && tuned <= limit) {
        messageSize = tuned;
      }
    } catch {
      // ignore
    }
    return messageSize;
  }

  // ─── Send File ──────────────────────────────────────────────────────

  async sendFile(file: File, relativePath?: string, opts?: SendOptions): Promise<void> {
    // Queue if at capacity
    if (this.sending >= MAX_CONCURRENT_TRANSFERS) {
      this.queue.push({ file, relativePath, opts });
      return;
    }

    this.sending++;
    const transferId = generateUUID();
    // Reserve 4 bytes for the chunk index header
    const chunkSize = this.pickMessageSize() - 4;
    const totalChunks = Math.ceil(file.size / chunkSize) || 1;

    const transfer: ActiveTransfer = {
      transferId,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'application/octet-stream',
      chunkSize,
      totalChunks,
      direction: 'sending',
      state: 'offered',
      chunksTransferred: 0,
      bytesTransferred: 0,
      startTime: Date.now(),
      speed: 0,
      eta: 0,
      file,
      opts,
      hashExpected: this.shouldHash(file.size),
      chunks: [],
      batch: { packets: [], bytes: 0, timer: null },
      isFolder: false,
      relativePath,
    };

    this.active.set(transferId, transfer);

    // Add to timeline
    useTimelineStore.getState().addEntry({
      id: generateUUID(),
      type: 'file_transfer',
      timestamp: Date.now(),
      direction: 'sent',
      transferId,
      fileName: file.name,
      fileSize: file.size,
      mimeType: transfer.mimeType,
      state: 'offered',
      progress: 0,
      speed: 0,
      eta: 0,
      isFolder: false,
      relativePath,
    });

    // Send offer via control channel
    const offer: FileOffer = {
      type: 'file_offer',
      transferId,
      fileName: file.name,
      fileSize: file.size,
      mimeType: transfer.mimeType,
      chunkSize,
      totalChunks,
      isFolder: false,
      relativePath,
    };

    webrtcManager.sendControlMessage(offer as unknown as PeerMessage);

    // Pre-create the striped file channels so they are open (or at least
    // in flight) by the time the peer's file_accept arrives — saves an RTT
    // per transfer on high-latency paths.
    webrtcManager.createFileChannels(transferId, this.fileChannelCount());
  }

  // ─── Send Multiple Files ────────────────────────────────────────────

  async sendFiles(files: FileList | File[]): Promise<void> {
    for (const file of Array.from(files)) {
      await this.sendFile(file);
    }
  }

  // ─── Send Folder ────────────────────────────────────────────────────

  async sendFolder(files: File[]): Promise<void> {
    for (const file of files) {
      const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      await this.sendFile(file, relativePath);
    }
  }

  // ─── Handle Incoming File Offer ─────────────────────────────────────

  handleFileOffer(offer: FileOffer): void {
    const transfer: ActiveTransfer = {
      transferId: offer.transferId,
      fileName: offer.fileName,
      fileSize: offer.fileSize,
      mimeType: offer.mimeType,
      chunkSize: offer.chunkSize,
      totalChunks: offer.totalChunks,
      direction: 'receiving',
      state: 'offered',
      chunksTransferred: 0,
      bytesTransferred: 0,
      startTime: Date.now(),
      speed: 0,
      eta: 0,
      chunks: new Array(offer.totalChunks),
      hashExpected: this.shouldHash(offer.fileSize),
      batch: { packets: [], bytes: 0, timer: null },
      isFolder: offer.isFolder,
      relativePath: offer.relativePath,
      // Benchmark files must not trigger a browser download on the peer
      opts: offer.fileName.startsWith('bench-') ? { skipDownload: true } : undefined,
    };

    this.active.set(offer.transferId, transfer);

    // Decide the receive path: OPFS worker (zero heap growth) when available,
    // in-memory fallback otherwise. Chunks arriving while the worker starts
    // are batched on the main thread and flushed once the mode is decided.
    const hasWorker = !!this.getReceiverWorker();
    if (hasWorker) {
      transfer.receiveMode = 'worker-pending';
      transfer.opfsName = `${offer.transferId}.bd`;
      this.startReceiverWorker(transfer);
    } else {
      transfer.receiveMode = 'memory';
    }

    // Add to timeline
    useTimelineStore.getState().addEntry({
      id: generateUUID(),
      type: 'file_transfer',
      timestamp: Date.now(),
      direction: 'received',
      transferId: offer.transferId,
      fileName: offer.fileName,
      fileSize: offer.fileSize,
      mimeType: offer.mimeType,
      state: 'offered',
      progress: 0,
      speed: 0,
      eta: 0,
      isFolder: offer.isFolder,
      relativePath: offer.relativePath,
    });

    if (!hasWorker && offer.fileSize > MEMORY_FALLBACK_MAX_BYTES) {
      // Heap budget: refuse rather than buffer a large file on the main
      // thread. Tell the peer so its side does not hang.
      const isInsecure = typeof window !== 'undefined' && !window.isSecureContext;
      const reason = isInsecure
        ? 'Receiver requires HTTPS for files > 256 MB (browser storage OPFS is restricted to Secure Contexts)'
        : 'Receiver storage (OPFS) is unavailable for files > 256 MB';
      this.failTransfer(transfer, reason);
      return;
    }

    // Storage quota pre-flight check when OPFS is active
    if (hasWorker && typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
      navigator.storage.estimate().then((est) => {
        if (est.quota !== undefined && est.usage !== undefined) {
          const available = est.quota - est.usage;
          if (available > 0 && available < offer.fileSize) {
            const reason = `Receiver storage quota is insufficient (available: ${formatBytes(available)}, needed: ${formatBytes(offer.fileSize)})`;
            this.failTransfer(transfer, reason);
          }
        }
      }).catch(() => {
        // ignore quota estimation error
      });
    }

    // Auto-accept (D4 in PRD: auto-accept by default)
    this.acceptTransfer(offer.transferId);
  }

  // ─── Accept Transfer ────────────────────────────────────────────────

  acceptTransfer(transferId: string): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;

    transfer.state = 'accepted';
    transfer.startTime = Date.now();

    useTimelineStore.getState().updateTransfer(transferId, { state: 'accepted' });

    // Send accept
    const accept: FileAccept = {
      type: 'file_accept',
      transferId,
    };
    webrtcManager.sendControlMessage(accept as unknown as PeerMessage);
  }

  // ─── Handle File Accept (sender side — start streaming) ──────────────

  async handleFileAccept(transferId: string): Promise<void> {
    const transfer = this.active.get(transferId);
    // Sender state starts at 'offered' and moves straight to 'transferring';
    // a repeat file_accept must not restart the stream.
    if (!transfer || !transfer.file || transfer.state !== 'offered') return;

    transfer.state = 'transferring';
    transfer.startTime = Date.now();
    useTimelineStore.getState().updateTransfer(transferId, { state: 'transferring' });
    metrics.transferStarted();

    // Channels are pre-created with the offer; create them here only if the
    // peer accepted before we sent the offer (defensive) or they were closed.
    const channels =
      webrtcManager.getFileChannels(transferId) ?? webrtcManager.createFileChannels(transferId, this.fileChannelCount());

    const waitForOpen = (ch: RTCDataChannel) =>
      new Promise<void>((resolve) => {
        if (ch.readyState === 'open') {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          ch.removeEventListener('open', handler);
          resolve();
        }, 5000);
        const handler = () => {
          clearTimeout(timer);
          ch.removeEventListener('open', handler);
          resolve();
        };
        ch.addEventListener('open', handler);
      });

    await Promise.all(channels.map(waitForOpen));
    await this.streamFile(transfer, channels);
  }

  // ─── Stream File ────────────────────────────────────────────────────

  private async streamFile(transfer: ActiveTransfer, channels: RTCDataChannel[]): Promise<void> {
    const { high, low } = this.watermarks();
    metrics.highWaterBytes = high;

    const openChannels = channels.filter((ch) => ch.readyState === 'open');
    const activeChannels = openChannels.length > 0 ? openChannels : channels;
    for (const channel of activeChannels) {
      channel.bufferedAmountLowThreshold = low;
    }

    const worker = this.getSenderWorker();
    if (worker) {
      await this.streamViaWorker(transfer, activeChannels, worker, high, low);
    } else {
      await this.streamViaMainThread(transfer, activeChannels, high, low);
    }
  }

  /** Worker path: worker reads+hashes+packetizes ahead, main only sends. */
  private streamViaWorker(
    transfer: ActiveTransfer,
    channels: RTCDataChannel[],
    worker: Worker,
    high: number,
    low: number
  ): Promise<void> {
    const transferId = transfer.transferId;
    return new Promise<void>((resolve) => {
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        this.senderHandlers.delete(transferId);
        transfer.streamSettle = undefined;
        resolve();
      };
      transfer.streamSettle = settle;

      // Batches must be enqueued strictly in order: if the final ('done')
      // batch were handled while an earlier one is still awaiting
      // backpressure, it would flip state to 'verifying' and the earlier
      // batch would abort mid-loop, silently dropping its tail packets.
      let chain: Promise<void> = Promise.resolve();
      this.senderHandlers.set(transferId, (msg) => {
        chain = chain
          .then(async () => {
            if (settled) return;
            if (msg.type === 'error') {
              this.failTransfer(transfer, `Sender worker error: ${msg.message}`);
              settle();
              return;
            }
            if (msg.type !== 'batch') return;

            // Cumulative worker timings → per-window metrics deltas
            const readDelta = msg.readMs - (transfer.lastReadMs ?? 0);
            transfer.lastReadMs = msg.readMs;
            if (readDelta > 0) metrics.markFileRead(readDelta);
            const hashDelta = msg.hashMs - (transfer.lastHashMs ?? 0);
            transfer.lastHashMs = msg.hashMs;
            if (hashDelta > 0) metrics.markHash(hashDelta, msg.bytes);
            const creditDelta = msg.creditWaitMs - (transfer.lastCreditWaitMs ?? 0);
            transfer.lastCreditWaitMs = msg.creditWaitMs;
            if (creditDelta > 0) metrics.markCreditWait(creditDelta);

            const ok = await this.enqueueBatch(transfer, channels, msg.packets, high, low);
            if (!ok) {
              settle();
              return;
            }

            if (msg.done) {
              await this.onAllPacketsEnqueued(transfer, msg.sha256);
              settle();
            } else {
              worker.postMessage({ type: 'credit', transferId, count: 1 } satisfies SenderInMsg);
            }
          })
          .catch((err) => {
            console.error('[Transfer] sender batch handler failed:', err);
            if (!settled) {
              this.failTransfer(transfer, `Sender batch failed: ${err}`);
              settle();
            }
          });
      });

      const blockSize = this.chunkAlignedBlock(transfer.chunkSize);
      worker.postMessage(
        {
          type: 'start',
          transferId,
          file: transfer.file!,
          chunkSize: transfer.chunkSize,
          blockSize,
          hash: !!transfer.hashExpected,
        } satisfies SenderInMsg
      );
      // Initial credits (default 4): batches pipeline ahead of the first send.
      worker.postMessage({ type: 'credit', transferId, count: this.initialCredits() } satisfies SenderInMsg);
    });
  }

  /** Fallback path: block reads on the main thread (still 1 copy per chunk). */
  private async streamViaMainThread(
    transfer: ActiveTransfer,
    channels: RTCDataChannel[],
    high: number,
    low: number
  ): Promise<void> {
    const file = transfer.file!;
    const chunkSize = transfer.chunkSize;
    const blockSize = this.chunkAlignedBlock(chunkSize);

    let hasher = transfer.hashExpected ? await createSHA256() : null;
    let offset = 0;

    while (offset < file.size && transfer.state === 'transferring') {
      const bytes = Math.min(blockSize, file.size - offset);
      const nChunks = Math.max(1, Math.ceil(bytes / chunkSize));

      const readStart = performance.now();
      const block = await file.slice(offset, offset + bytes).arrayBuffer();
      metrics.markFileRead(performance.now() - readStart);
      if (transfer.state !== 'transferring') return;

      if (hasher) {
        const hashStart = performance.now();
        hasher.update(new Uint8Array(block));
        metrics.markHash(performance.now() - hashStart, bytes);
      }

      const packets: ArrayBuffer[] = new Array(nChunks);
      for (let c = 0; c < nChunks; c++) {
        const cs = Math.min(chunkSize, bytes - c * chunkSize);
        const packet = new Uint8Array(4 + cs);
        new DataView(packet.buffer).setUint32(0, transfer.chunksTransferred + c, false);
        packet.set(new Uint8Array(block, c * chunkSize, cs), 4);
        packets[c] = packet.buffer;
      }

      const ok = await this.enqueueBatch(transfer, channels, packets, high, low);
      if (!ok) return;

      offset += bytes;
    }

    if (offset >= file.size && transfer.state === 'transferring') {
      const sha256 = hasher ? hasher.digest('hex') : undefined;
      await this.onAllPacketsEnqueued(transfer, sha256);
    }
  }

  /** Block size rounded down to a whole number of chunks (no split chunks). */
  private chunkAlignedBlock(chunkSize: number): number {
    const target = this.blockTarget();
    return chunkSize * Math.max(1, Math.floor(target / chunkSize));
  }

  /**
   * Send one batch of packets with watermark backpressure, striping across
   * channels. Returns false if the transfer was cancelled or failed while
   * waiting.
   */
  private async enqueueBatch(
    transfer: ActiveTransfer,
    channels: RTCDataChannel[],
    packets: ArrayBuffer[],
    high: number,
    low: number
  ): Promise<boolean> {
    const file = transfer.file;
    for (const buf of packets) {
      if (transfer.state !== 'transferring') return false;

      // Stripe across channels: pick channel with lowest buffer occupancy
      const channel = channels.reduce((prev, curr) =>
        curr.bufferedAmount < prev.bufferedAmount ? curr : prev
      );

      if (channel.bufferedAmount > high) {
        const waitStart = performance.now();
        await this.waitForLow(channel, low);
        metrics.markEnqueueWait(performance.now() - waitStart);
        if (transfer.state !== 'transferring') return false;
      }

      try {
        channel.send(buf);
      } catch (err) {
        console.error('[Transfer] Send failed:', err);
        this.failTransfer(transfer, `Send failed: ${err}`);
        return false;
      }
      metrics.markSent(buf.byteLength);

      transfer.chunksTransferred++;
      if (file) {
        transfer.bytesTransferred = Math.min(transfer.bytesTransferred + (buf.byteLength - 4), file.size);
      }

      this.progressTick(transfer);
    }
    return true;
  }

  private waitForLow(channel: RTCDataChannel, low: number): Promise<void> {
    return new Promise<void>((resolve) => {
      channel.bufferedAmountLowThreshold = low;
      const done = () => {
        channel.removeEventListener('bufferedamountlow', onLow);
        channel.removeEventListener('close', done);
        resolve();
      };
      const onLow = () => done();
      channel.addEventListener('bufferedamountlow', onLow);
      // A cancelled/closed channel would otherwise never fire bufferedamountlow
      channel.addEventListener('close', done);
      if (channel.bufferedAmount <= low) {
        done();
      }
    });
  }

  /** All packets are in SCTP buffers: send file_complete and wrap up. */
  private async onAllPacketsEnqueued(transfer: ActiveTransfer, sha256?: string): Promise<void> {
    if (transfer.state !== 'transferring') return;

    const elapsed = (Date.now() - transfer.startTime) / 1000;
    transfer.speed = elapsed > 0 ? transfer.fileSize / elapsed : 0;
    transfer.eta = 0;
    transfer.localSha256 = sha256;

    const complete: FileComplete = {
      type: 'file_complete',
      transferId: transfer.transferId,
      ...(sha256 ? { sha256 } : {}),
    };
    webrtcManager.sendControlMessage(complete as unknown as PeerMessage);

    if (!sha256) {
      // No digest to exchange — nothing to verify against.
      this.senderComplete(transfer, undefined, undefined);
      return;
    }

    // Wait for the peer's file_verified (bounded); if the peer has no local
    // digest to compare (its own settings skipped hashing), fall back to
    // completed-unverified instead of hanging.
    transfer.state = 'verifying';
    useTimelineStore.getState().updateTransfer(transfer.transferId, { state: 'verifying' });
    transfer.verifyTimer = setTimeout(() => {
      transfer.verifyTimer = undefined;
      if (transfer.state === 'verifying') {
        this.senderComplete(transfer, sha256, undefined);
      }
    }, VERIFY_TIMEOUT_MS);
  }

  private senderComplete(transfer: ActiveTransfer, sha256?: string, verified?: boolean): void {
    if (transfer.state === 'completed' || transfer.state === 'failed') return;
    if (transfer.verifyTimer) {
      clearTimeout(transfer.verifyTimer);
      transfer.verifyTimer = undefined;
    }
    transfer.state = 'completed';
    transfer.sha256 = sha256;
    this.sending--;
    metrics.transferFinished();

    // Safe to close only once the peer has confirmed it holds every byte;
    // otherwise the closing procedure could discard tail data still queued
    // in our SCTP send buffer. Without verification, the receiver closes its
    // side after finalize and our onclose handler cleans up the map.
    if (verified === true) {
      webrtcManager.closeFileChannels(transfer.transferId);
    }

    useTimelineStore.getState().updateTransfer(transfer.transferId, {
      state: 'completed',
      progress: 1,
      sha256,
    });

    transfer.opts?.onComplete?.();
    this.emitComplete({
      transferId: transfer.transferId,
      direction: 'sending',
      fileName: transfer.fileName,
      bytes: transfer.fileSize,
      sha256,
      verified,
      ms: Date.now() - transfer.startTime,
    });

    this.processQueue();
  }

  /** Receiver confirmed (or refuted) the digest. */
  handleFileVerified(transferId: string, ok: boolean): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;
    if (transfer.verifyTimer) {
      clearTimeout(transfer.verifyTimer);
      transfer.verifyTimer = undefined;
    }
    if (transfer.state !== 'verifying') return;

    if (ok) {
      this.senderComplete(transfer, transfer.localSha256, true);
    } else {
      this.failTransfer(transfer, 'Peer reported an integrity mismatch', true);
    }
  }

  // ─── Handle Incoming File Chunk (receiver side) ──────────────────────

  handleFileChunk(transferId: string, data: ArrayBuffer): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;
    metrics.markReceived(data.byteLength);

    if (transfer.state === 'accepted') {
      transfer.ttfbMs = Date.now() - transfer.startTime;
      transfer.state = 'transferring';
      transfer.startTime = Date.now();
      transfer.lastUiUpdate = 0;
      metrics.transferStarted();
    }

    if (data.byteLength < 4) return;

    if (transfer.receiveMode === 'memory') {
      this.ingestMemoryChunk(transfer, data);
    } else {
      // OPFS worker path: no copy, no per-chunk slot — just batch the
      // original buffer (header included; the worker skips it via a view).
      transfer.chunksTransferred++;
      transfer.bytesTransferred += data.byteLength - 4;

      const batch = transfer.batch;
      batch.packets.push(data);
      batch.bytes += data.byteLength;
      this.queuedBytes += data.byteLength;
      metrics.workerQueueBytes = this.queuedBytes;

      if (batch.bytes >= RECEIVER_BATCH_BYTES) {
        this.flushBatch(transfer);
      } else if (!batch.timer) {
        batch.timer = setTimeout(() => this.flushBatch(transfer), RECEIVER_BATCH_MS);
      }
    }

    this.progressTick(transfer);
    this.maybeFinalize(transfer);
  }

  private ingestMemoryChunk(transfer: ActiveTransfer, data: ArrayBuffer): void {
    const chunkIndex = new DataView(data).getUint32(0, false);
    if (chunkIndex >= transfer.totalChunks || transfer.chunks[chunkIndex]) return;
    const payload = data.slice(4);
    transfer.chunks[chunkIndex] = payload;
    transfer.chunksTransferred++;
    transfer.bytesTransferred += payload.byteLength;
  }

  private flushBatch(transfer: ActiveTransfer): void {
    const batch = transfer.batch;
    if (batch.timer) {
      clearTimeout(batch.timer);
      batch.timer = null;
    }
    if (batch.packets.length === 0) return;

    if (transfer.receiveMode === 'worker') {
      const worker = this.receiverWorker;
      if (worker) {
        worker.postMessage(
          { type: 'chunks', transferId: transfer.transferId, packets: batch.packets } satisfies ReceiverInMsg,
          batch.packets
        );
      } else {
        // Worker vanished mid-transfer — fail fast rather than drop data.
        this.failTransfer(transfer, 'Receiver worker unavailable');
        return;
      }
    } else if (transfer.receiveMode === 'worker-pending') {
      // Keep packets queued; flushed on ready/error decision.
      return;
    } else {
      for (const packet of batch.packets) {
        this.ingestMemoryChunk(transfer, packet);
      }
    }

    this.queuedBytes -= batch.bytes;
    if (this.queuedBytes < 0) this.queuedBytes = 0;
    metrics.workerQueueBytes = this.queuedBytes;
    batch.packets = [];
    batch.bytes = 0;
  }

  // ─── Handle File Complete (receiver side) ────────────────────────────

  handleFileComplete(transferId: string, sha256?: string): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;

    transfer.completeReceived = true;
    if (sha256) transfer.remoteSha256 = sha256;
    this.maybeFinalize(transfer);
  }

  private maybeFinalize(transfer: ActiveTransfer): void {
    if (transfer.finalizing) return;
    if (!transfer.completeReceived) return;
    if (transfer.chunksTransferred < transfer.totalChunks) return;
    // Worker mode not decided yet — the ready/error path re-invokes us.
    if (transfer.receiveMode === 'worker-pending') return;

    transfer.finalizing = true;
    this.flushBatch(transfer);

    if (transfer.receiveMode === 'memory') {
      void this.finalizeMemory(transfer);
      return;
    }

    transfer.state = 'verifying';
    useTimelineStore.getState().updateTransfer(transfer.transferId, { state: 'verifying' });
    this.receiverWorker?.postMessage({ type: 'finish', transferId: transfer.transferId } satisfies ReceiverInMsg);
  }

  /** In-memory fallback: hash in index order, assemble Blob, verify. */
  private async finalizeMemory(transfer: ActiveTransfer): Promise<void> {
    if (transfer.state === 'completed' || transfer.state === 'failed') return;

    if (transfer.hashExpected) {
      transfer.state = 'verifying';
      useTimelineStore.getState().updateTransfer(transfer.transferId, { state: 'verifying', progress: 1 });
      try {
        const hasher = await createSHA256();
        for (let i = 0; i < transfer.totalChunks; i++) {
          const chunk = transfer.chunks[i];
          if (chunk) hasher.update(new Uint8Array(chunk));
        }
        transfer.localSha256 = hasher.digest('hex');
      } catch {
        transfer.localSha256 = undefined;
      }
    }

    const ok = this.verifyAgainstRemote(transfer);
    if (ok === false) return; // mismatch handled inside (file_verified + fail)

    const blob = new Blob(transfer.chunks, { type: transfer.mimeType });
    const blobUrl = URL.createObjectURL(blob);
    transfer.chunks = [];

    this.finishReceive(transfer, blobUrl, ok === true);
  }

  private verifyAgainstRemote(transfer: ActiveTransfer): boolean | undefined {
    if (!transfer.remoteSha256 || !transfer.localSha256) return undefined;
    const ok = transfer.remoteSha256 === transfer.localSha256;
    this.sendVerified(transfer.transferId, ok);
    if (!ok) {
      this.failTransfer(transfer, 'SHA-256 mismatch', true);
      return false;
    }
    return true;
  }

  private sendVerified(transferId: string, ok: boolean): void {
    webrtcManager.sendControlMessage({
      type: 'file_verified',
      transferId,
      ok,
    } as unknown as PeerMessage);
  }

  private finishReceive(transfer: ActiveTransfer, blobUrl: string, verified: boolean | undefined): void {
    transfer.state = 'completed';

    // Every byte has been written and flushed locally, so nothing is in
    // flight toward us and nothing is queued on our side — closing frees the
    // SCTP streams and lets the sender's channel map clean up via onclose.
    webrtcManager.closeFileChannels(transfer.transferId);

    useTimelineStore.getState().updateTransfer(transfer.transferId, {
      state: 'completed',
      progress: 1,
      blobUrl,
      sha256: transfer.localSha256,
    });

    this.emitComplete({
      transferId: transfer.transferId,
      direction: 'receiving',
      fileName: transfer.fileName,
      bytes: transfer.fileSize,
      sha256: transfer.localSha256,
      verified,
      ms: Date.now() - transfer.startTime,
      firstByteMs: transfer.ttfbMs,
    });

    if (!transfer.opts?.skipDownload) {
      this.downloadFile(blobUrl, transfer.fileName);
    }
  }

  // ─── Receiver worker plumbing ───────────────────────────────────────

  private getReceiverWorker(): Worker | null {
    if (this.receiverWorkerFailed) return null;
    if (this.receiverWorker) return this.receiverWorker;
    if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
      this.receiverWorkerFailed = true;
      console.warn('[Transfer] receiver memory mode: OPFS unavailable');
      return null;
    }
    try {
      const worker = new Worker(new URL('./workers/receiver.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<ReceiverOutMsg>) => this.onReceiverMessage(e.data);
      worker.onerror = () => {
        // Worker-level failure (module load, crash): subsequent transfers
        // fall back to memory; running ones fail via error messages.
        console.warn('[Transfer] receiver worker crashed — falling back to memory mode');
        this.receiverWorkerFailed = true;
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        this.receiverWorker = null;
      };
      this.receiverWorker = worker;
      return worker;
    } catch (err) {
      console.warn('[Transfer] receiver worker unavailable:', err);
      this.receiverWorkerFailed = true;
      return null;
    }
  }

  private startReceiverWorker(transfer: ActiveTransfer): void {
    if (transfer.fileSize <= MEMORY_MODE_MAX_BYTES) {
      // Small file: per-file OPFS handle open/flush latency (~seconds) dwarfs
      // the ~94 ms of actual streaming. Buffer on the main thread instead.
      this.resolveReceiverMode(transfer, false);
      return;
    }

    const worker = this.getReceiverWorker();
    if (!worker) {
      this.resolveReceiverMode(transfer, false);
      return;
    }

    const transferId = transfer.transferId;
    // OPFS sync-handle creation/truncate can exceed a few seconds on very
    // large files; scale the ready window so big transfers don't spuriously
    // fall back to memory mode. Cap at 15 s regardless.
    const timeoutMs = Math.min(
      15000,
      3000 + Math.ceil(transfer.fileSize / (1024 * 1024 * 1024)) * 2000
    );
    const timer = setTimeout(() => {
      const waiter = this.receiverReadyWaiters.get(transferId);
      if (waiter) {
        console.warn(`[Transfer] receiver worker ready timeout for ${transfer.fileName} — memory mode`);
        transfer.startError = 'Receiver worker ready timeout (OPFS storage)';
        this.receiverReadyWaiters.delete(transferId);
        this.receiverHandlers.delete(transferId);
        worker.postMessage({ type: 'cancel', transferId } satisfies ReceiverInMsg);
        this.resolveReceiverMode(transfer, false);
      }
    }, timeoutMs);

    this.receiverReadyWaiters.set(transferId, {
      resolve: (ok) => {
        clearTimeout(timer);
        this.receiverReadyWaiters.delete(transferId);
        this.resolveReceiverMode(transfer, ok);
      },
      timer,
    });

    this.receiverHandlers.set(transferId, (msg) => {
      if (msg.type === 'ready') {
        const waiter = this.receiverReadyWaiters.get(transferId);
        waiter?.resolve(true);
        // Switch to the steady-state handler for the rest of the transfer.
        this.receiverHandlers.set(transferId, (m) => this.onReceiverRunMessage(transfer, m));
        // Chunks may have been queued while starting; finalize may be pending.
        this.flushBatch(transfer);
        this.maybeFinalize(transfer);
      } else if (msg.type === 'error' && msg.phase === 'start') {
        console.warn(`[Transfer] receiver worker start error for ${transfer.fileName}: ${msg.message}`);
        transfer.startError = msg.message;
        const waiter = this.receiverReadyWaiters.get(transferId);
        waiter?.resolve(false);
      }
    });

    worker.postMessage({
      type: 'start',
      transferId,
      name: transfer.opfsName!,
      chunkSize: transfer.chunkSize,
      totalChunks: transfer.totalChunks,
      fileSize: transfer.fileSize,
      hash: !!transfer.hashExpected,
    } satisfies ReceiverInMsg);
  }

  private resolveReceiverMode(transfer: ActiveTransfer, ok: boolean): void {
    if (transfer.receiveMode !== 'worker-pending') return;
    if (!ok && transfer.fileSize > MEMORY_FALLBACK_MAX_BYTES) {
      // Heap budget: buffering a large file on the main thread would blow
      // the 300 MB cap — fail fast with a clear reason instead.
      this.receiverHandlers.delete(transfer.transferId);
      const isInsecure = typeof window !== 'undefined' && !window.isSecureContext;
      const reason =
        transfer.startError ||
        (isInsecure
          ? 'Receiver requires HTTPS for files > 256 MB (browser storage OPFS is restricted to Secure Contexts)'
          : 'Receiver storage unavailable (OPFS worker) — file too large to buffer in memory');
      this.failTransfer(transfer, reason);
      return;
    }
    transfer.receiveMode = ok ? 'worker' : 'memory';
    if (!ok) {
      // Worker unusable: dispose of it and drain queued packets into memory.
      this.receiverHandlers.delete(transfer.transferId);
      this.flushBatch(transfer);
    }
    this.maybeFinalize(transfer);
  }

  private onReceiverMessage(msg: ReceiverOutMsg): void {
    const handler = this.receiverHandlers.get(msg.transferId);
    if (handler) {
      handler(msg);
      return;
    }
    // No handler (timed out / already finished) — run-level errors still
    // matter for an active transfer.
    if (msg.type === 'error' && msg.phase === 'run') {
      const transfer = this.active.get(msg.transferId);
      if (transfer) this.failTransfer(transfer, `Receiver worker error: ${msg.message}`);
    }
  }

  private onReceiverRunMessage(transfer: ActiveTransfer, msg: ReceiverOutMsg): void {
    switch (msg.type) {
      case 'stats': {
        const writeDelta = msg.writeMs - (transfer.lastWriteMs ?? 0);
        transfer.lastWriteMs = msg.writeMs;
        const wroteDelta = msg.wroteBytes - (transfer.lastWroteBytes ?? 0);
        transfer.lastWroteBytes = msg.wroteBytes;
        if (writeDelta > 0 || wroteDelta > 0) metrics.markOpfsWrite(writeDelta, Math.max(0, wroteDelta));
        break;
      }
      case 'done':
        void this.onReceiverDone(transfer, msg);
        break;
      case 'error':
        if (msg.phase === 'run') this.failTransfer(transfer, `Receiver worker error: ${msg.message}`);
        break;
      case 'ready':
        break;
    }
  }

  private async onReceiverDone(
    transfer: ActiveTransfer,
    msg: Extract<ReceiverOutMsg, { type: 'done' }>
  ): Promise<void> {
    if (transfer.state === 'failed' || transfer.state === 'cancelled' || transfer.state === 'completed') return;

    const writeDelta = msg.writeMs - (transfer.lastWriteMs ?? 0);
    transfer.lastWriteMs = msg.writeMs;
    const wroteDelta = msg.wroteBytes - (transfer.lastWroteBytes ?? 0);
    transfer.lastWroteBytes = msg.wroteBytes;
    if (writeDelta > 0) metrics.markOpfsWrite(writeDelta, Math.max(0, wroteDelta));
    if (msg.hashMs > 0) metrics.markHash(msg.hashMs, transfer.fileSize);
    if (msg.sha256) transfer.localSha256 = msg.sha256;
    if (import.meta.env.DEV) {
      console.warn(
        `[Perf] opfs rx done: write=${msg.writeMs.toFixed(0)}ms hash=${msg.hashMs.toFixed(0)}ms ` +
          `flush=${(msg.flushMs ?? 0).toFixed(0)}ms open=${(msg.openMs ?? 0).toFixed(0)}ms`
      );
    }

    const ok = this.verifyAgainstRemote(transfer);
    if (ok === false) return;

    // Re-open the OPFS file on the main thread (zero copy) for the blob URL
    // used by auto-download, previews and the timeline download button.
    try {
      const dir = await getOpfsDir(true);
      const fileHandle = await getOpfsFile(dir, msg.name, false);
      const file = await fileHandle.getFile();
      const blobUrl = URL.createObjectURL(file);
      this.finishReceive(transfer, blobUrl, ok === true);
    } catch (err) {
      this.failTransfer(transfer, `Failed to open received file: ${err}`);
    }
  }

  // ─── Sender worker plumbing ─────────────────────────────────────────

  private getSenderWorker(): Worker | null {
    if (this.senderWorkerFailed) return null;
    if (this.senderWorker) return this.senderWorker;
    try {
      const worker = new Worker(new URL('./workers/sender.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<SenderOutMsg>) => {
        this.senderHandlers.get(e.data.transferId)?.(e.data);
      };
      worker.onerror = () => {
        this.senderWorkerFailed = true;
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        this.senderWorker = null;
      };
      this.senderWorker = worker;
      return worker;
    } catch {
      this.senderWorkerFailed = true;
      return null;
    }
  }

  // ─── Cancel Transfer ────────────────────────────────────────────────

  cancelTransfer(transferId: string, reason?: string): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;
    if (transfer.state === 'cancelled' || transfer.state === 'completed' || transfer.state === 'failed') return;

    const wasActive =
      transfer.state === 'transferring' || transfer.state === 'verifying' || transfer.state === 'accepted';
    transfer.state = 'cancelled';

    if (transfer.verifyTimer) {
      clearTimeout(transfer.verifyTimer);
      transfer.verifyTimer = undefined;
    }
    transfer.streamSettle?.();
    this.stopWorkers(transfer);
    this.clearBatch(transfer);

    webrtcManager.closeFileChannels(transferId);
    useTimelineStore.getState().updateTransfer(transferId, { state: 'cancelled', error: reason });

    if (wasActive) metrics.transferFinished();

    if (transfer.direction === 'sending') {
      this.sending--;
      transfer.opts?.onComplete?.();
      this.processQueue();
    }

    webrtcManager.sendControlMessage({
      type: 'file_cancel',
      transferId,
      ...(reason ? { reason } : {}),
    } as unknown as PeerMessage);
  }

  // ─── Failure / cleanup helpers ──────────────────────────────────────

  private failTransfer(transfer: ActiveTransfer, reason: string, integrity = false): void {
    if (transfer.state === 'failed' || transfer.state === 'cancelled' || transfer.state === 'completed') return;
    const wasActive =
      transfer.state === 'transferring' || transfer.state === 'verifying' || transfer.state === 'accepted';
    transfer.state = 'failed';
    transfer.failReason = reason;

    if (transfer.verifyTimer) {
      clearTimeout(transfer.verifyTimer);
      transfer.verifyTimer = undefined;
    }
    transfer.streamSettle?.();
    this.stopWorkers(transfer);
    this.clearBatch(transfer);

    webrtcManager.closeFileChannels(transfer.transferId);
    useTimelineStore.getState().updateTransfer(transfer.transferId, { state: 'failed', error: reason });

    if (wasActive) metrics.transferFinished();
    console.warn(`[Transfer] ${transfer.direction} ${transfer.transferId} failed${integrity ? ' (integrity)' : ''}: ${reason}`);

    if (transfer.direction === 'sending') {
      this.sending--;
      this.processQueue();
    }

    webrtcManager.sendControlMessage({
      type: 'file_cancel',
      transferId: transfer.transferId,
      reason,
    } as unknown as PeerMessage);
  }

  private stopWorkers(transfer: ActiveTransfer): void {
    if (transfer.direction === 'sending') {
      if (this.senderHandlers.has(transfer.transferId) || transfer.streamSettle) {
        this.senderWorker?.postMessage({ type: 'cancel', transferId: transfer.transferId } satisfies SenderInMsg);
      }
      this.senderHandlers.delete(transfer.transferId);
    } else {
      if (transfer.receiveMode === 'worker' || transfer.receiveMode === 'worker-pending') {
        this.receiverWorker?.postMessage({ type: 'cancel', transferId: transfer.transferId } satisfies ReceiverInMsg);
      }
      this.receiverHandlers.delete(transfer.transferId);
      const waiter = this.receiverReadyWaiters.get(transfer.transferId);
      if (waiter) {
        clearTimeout(waiter.timer);
        this.receiverReadyWaiters.delete(transfer.transferId);
        waiter.resolve(false);
      }
    }
  }

  private clearBatch(transfer: ActiveTransfer): void {
    const batch = transfer.batch;
    if (batch.timer) {
      clearTimeout(batch.timer);
      batch.timer = null;
    }
    this.queuedBytes -= batch.bytes;
    if (this.queuedBytes < 0) this.queuedBytes = 0;
    metrics.workerQueueBytes = this.queuedBytes;
    batch.packets = [];
    batch.bytes = 0;
  }

  // ─── Progress (throttled ~80 ms to keep the network saturated) ──────

  private progressTick(transfer: ActiveTransfer): void {
    if (transfer.state !== 'transferring') return;
    const now = Date.now();
    const budget = Number(localStorage.getItem(BENCH_UI_KEY)) || UI_UPDATE_DEFAULT_MS;
    if (now - (transfer.lastUiUpdate || 0) <= budget) return;
    transfer.lastUiUpdate = now;
    metrics.markUiUpdate();

    const elapsed = (now - transfer.startTime) / 1000;
    transfer.speed = elapsed > 0 ? transfer.bytesTransferred / elapsed : 0;
    const remaining = Math.max(0, transfer.fileSize - transfer.bytesTransferred);
    transfer.eta = transfer.speed > 0 ? remaining / transfer.speed : 0;

    const progress = transfer.fileSize > 0 ? transfer.bytesTransferred / transfer.fileSize : 1;
    useTimelineStore.getState().updateTransfer(transfer.transferId, {
      state: 'transferring',
      progress: Math.min(1, progress),
      speed: transfer.speed,
      eta: transfer.eta,
    });
  }

  // ─── Download Helper ────────────────────────────────────────────────

  private downloadFile(blobUrl: string, fileName: string): void {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  // ─── Queue Processing ───────────────────────────────────────────────

  private processQueue(): void {
    while (this.queue.length > 0 && this.sending < MAX_CONCURRENT_TRANSFERS) {
      const next = this.queue.shift();
      if (next) {
        this.sendFile(next.file, next.relativePath, next.opts);
      }
    }
  }

  // ─── Get Transfer ───────────────────────────────────────────────────

  getTransfer(transferId: string): ActiveTransfer | undefined {
    return this.active.get(transferId);
  }

  // ─── Cleanup ────────────────────────────────────────────────────────

  reset(): void {
    for (const transfer of this.active.values()) {
      if (transfer.verifyTimer) clearTimeout(transfer.verifyTimer);
      if (transfer.batch.timer) clearTimeout(transfer.batch.timer);
      transfer.streamSettle?.();
    }
    this.active.clear();
    this.queue = [];
    this.sending = 0;
    this.queuedBytes = 0;
    metrics.workerQueueBytes = 0;
    for (const waiter of this.receiverReadyWaiters.values()) {
      clearTimeout(waiter.timer);
      waiter.resolve(false);
    }
    this.receiverReadyWaiters.clear();
    this.receiverHandlers.clear();
    this.senderHandlers.clear();
  }
}

// Singleton
export const transferEngine = new TransferEngine();
