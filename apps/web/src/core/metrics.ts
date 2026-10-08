/**
 * BeamDrop Performance Metrics
 *
 * Collects live transfer metrics for the bottleneck finder:
 *  - sender: bytes/s, bufferedAmount occupancy (avg / empty% / above-high%),
 *    file-read time, main-thread long tasks, UI update rate
 *  - receiver: bytes/s, OPFS write time, hash time, worker queue depth
 *  - connection: selected candidate pair type, RTT, availableOutgoingBitrate,
 *    pc.sctp.maxMessageSize
 *
 * When the page is loaded with ?debug=1 a snapshot is logged once per second
 * and window.__beamdropMetrics always exposes the latest snapshot.
 */

import { webrtcManager } from './webrtc';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface MetricsSnapshot {
  ts: number;
  // sender (per-second window)
  sendBps: number;
  chunksSent: number;
  bufferedAvgBytes: number;
  bufferedEmptyPct: number;
  bufferedHighPct: number;
  fileReadMs: number;
  fileReadOps: number;
  // receiver (per-second window)
  recvBps: number;
  chunksReceived: number;
  opfsWriteMs: number;
  opfsWriteBytes: number;
  hashMs: number;
  hashBytes: number;
  workerQueueBytes: number;
  // main thread
  longTasks: number;
  longTaskMs: number;
  uiUpdates: number;
  // connection (last sampled)
  candidateType: string;
  rttMs: number;
  availableOutgoingBitrateBps: number;
  maxMessageSize: number;
  // heap (Chromium only)
  usedHeapBytes: number | null;
}

/**
 * Run-level cumulative totals since the last resetAll(). Unlike the
 * per-second snapshot window these never roll over mid-transfer, so the
 * benchmark harness can diff two totals() calls to attribute time spent in
 * each pipeline stage over a whole test.
 */
export interface MetricsTotals {
  sentBytes: number;
  recvBytes: number;
  readMs: number;
  hashMs: number;
  hashBytes: number;
  writeMs: number;
  writeBytes: number;
  enqueueWaitMs: number;
  creditWaitMs: number;
  longTasks: number;
  longTaskMs: number;
  uiUpdates: number;
  bufferedAvgBytes: number;
  bufferedEmptyPct: number;
  bufferedHighPct: number;
  bufferedSamples: number;
}

// ─── Collector ──────────────────────────────────────────────────────────────

class MetricsCollector {
  readonly debug: boolean =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('debug') === '1';

  private started = false;
  private longObserver: PerformanceObserver | null = null;

  // per-window counters (reset every tick)
  private winSentBytes = 0;
  private winSentChunks = 0;
  private winRecvBytes = 0;
  private winRecvChunks = 0;
  private winReadMs = 0;
  private winReadOps = 0;
  private winWriteMs = 0;
  private winWriteBytes = 0;
  private winHashMs = 0;
  private winHashBytes = 0;
  private winLongTasks = 0;
  private winLongTaskMs = 0;
  private winUiUpdates = 0;
  private winTickStart = 0;

  // cumulative totals (reset with resetAll)
  totalSentBytes = 0;
  totalRecvBytes = 0;

  // run-level cumulative stage timings (reset with resetAll, never tick-reset)
  runReadMs = 0;
  runHashMs = 0;
  runHashBytes = 0;
  runWriteMs = 0;
  runWriteBytes = 0;
  runEnqueueWaitMs = 0;
  runCreditWaitMs = 0;
  runLongTasks = 0;
  runLongTaskMs = 0;
  runUiUpdates = 0;

  // bufferedAmount sampling (while a transfer is active)
  private activeTransfers = 0;
  private bufSamples = 0;
  private bufSum = 0;
  private bufEmpty = 0;
  private bufHigh = 0;
  // run-level buffered occupancy (reset with resetAll only)
  private runBufSamples = 0;
  private runBufSum = 0;
  private runBufEmpty = 0;
  private runBufHigh = 0;
  /** threshold for "above high-watermark" — set by transfer engine */
  highWaterBytes = 4 * 1024 * 1024;

  // receiver-side queue depth (bytes waiting for the writer worker)
  workerQueueBytes = 0;

  // last connection sample
  private conn: Pick<
    MetricsSnapshot,
    'candidateType' | 'rttMs' | 'availableOutgoingBitrateBps' | 'maxMessageSize'
  > = {
    candidateType: 'unknown',
    rttMs: 0,
    availableOutgoingBitrateBps: 0,
    maxMessageSize: 0,
  };

  private last: MetricsSnapshot | null = null;

  // ─── Lifecycle ──────────────────────────────────────────────────────

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.winTickStart = performance.now();

    // Long tasks (Chromium / Firefox; Safari has no 'longtask' observer)
    try {
      this.longObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          this.winLongTasks++;
          this.winLongTaskMs += entry.duration;
          this.runLongTasks++;
          this.runLongTaskMs += entry.duration;
        }
      });
      this.longObserver.observe({ entryTypes: ['longtask'] });
    } catch {
      this.longObserver = null;
    }

    setInterval(() => this.tick(), 1000);
    setInterval(() => void this.sampleConnection(), 1000);
    // buffer occupancy sampling — cheap, always on once started
    setInterval(() => this.sampleBuffered(), 100);

    if (this.debug) console.log('[Metrics] collector started (?debug=1)');
  }

  resetAll(): void {
    this.winSentBytes = 0;
    this.winSentChunks = 0;
    this.winRecvBytes = 0;
    this.winRecvChunks = 0;
    this.winReadMs = 0;
    this.winReadOps = 0;
    this.winWriteMs = 0;
    this.winWriteBytes = 0;
    this.winHashMs = 0;
    this.winHashBytes = 0;
    this.winLongTasks = 0;
    this.winLongTaskMs = 0;
    this.winUiUpdates = 0;
    this.totalSentBytes = 0;
    this.totalRecvBytes = 0;
    this.runReadMs = 0;
    this.runHashMs = 0;
    this.runHashBytes = 0;
    this.runWriteMs = 0;
    this.runWriteBytes = 0;
    this.runEnqueueWaitMs = 0;
    this.runCreditWaitMs = 0;
    this.runLongTasks = 0;
    this.runLongTaskMs = 0;
    this.runUiUpdates = 0;
    this.bufSamples = 0;
    this.bufSum = 0;
    this.bufEmpty = 0;
    this.bufHigh = 0;
    this.runBufSamples = 0;
    this.runBufSum = 0;
    this.runBufEmpty = 0;
    this.runBufHigh = 0;
    this.workerQueueBytes = 0;
  }

  // ─── Instrumentation hooks ───────────────────────────────────────────

  markSent(bytes: number): void {
    this.winSentBytes += bytes;
    this.winSentChunks++;
    this.totalSentBytes += bytes;
    this.start();
  }

  markReceived(bytes: number): void {
    this.winRecvBytes += bytes;
    this.winRecvChunks++;
    this.totalRecvBytes += bytes;
    this.start();
  }

  markFileRead(ms: number): void {
    this.winReadMs += ms;
    this.winReadOps++;
    this.runReadMs += ms;
  }

  markOpfsWrite(ms: number, bytes: number): void {
    this.winWriteMs += ms;
    this.winWriteBytes += bytes;
    this.runWriteMs += ms;
    this.runWriteBytes += bytes;
    this.start();
  }

  markHash(ms: number, bytes: number): void {
    this.winHashMs += ms;
    this.winHashBytes += bytes;
    this.runHashMs += ms;
    this.runHashBytes += bytes;
  }

  /** Main-thread time spent blocked on channel backpressure (waitForLow). */
  markEnqueueWait(ms: number): void {
    this.runEnqueueWaitMs += ms;
  }

  /** Sender-worker time spent waiting for enqueue credits. */
  markCreditWait(ms: number): void {
    this.runCreditWaitMs += ms;
  }

  markUiUpdate(): void {
    this.winUiUpdates++;
    this.runUiUpdates++;
  }

  setWorkerQueue(bytes: number): void {
    this.workerQueueBytes = bytes;
  }

  transferStarted(): void {
    this.activeTransfers++;
    this.start();
  }

  transferFinished(): void {
    this.activeTransfers = Math.max(0, this.activeTransfers - 1);
  }

  // ─── Sampling ────────────────────────────────────────────────────────

  private sampleBuffered(): void {
    if (this.activeTransfers === 0) return;
    let total = 0;
    let sawChannel = false;
    for (const list of webrtcManager.allFileChannels()) {
      for (const ch of list) {
        if (ch.readyState !== 'open') continue;
        sawChannel = true;
        total += ch.bufferedAmount;
      }
    }
    if (!sawChannel) return;
    this.bufSamples++;
    this.bufSum += total;
    if (total === 0) this.bufEmpty++;
    if (total >= this.highWaterBytes) this.bufHigh++;
    this.runBufSamples++;
    this.runBufSum += total;
    if (total === 0) this.runBufEmpty++;
    if (total >= this.highWaterBytes) this.runBufHigh++;
  }

  private async sampleConnection(): Promise<void> {
    const pc = webrtcManager.peerConnection;
    if (!pc || pc.connectionState !== 'connected') return;
    try {
      const stats = await pc.getStats();
      let pair: (RTCStats & Record<string, unknown>) | undefined;
      for (const [, report] of stats) {
        const r = report as RTCStats & Record<string, unknown>;
        if (r.type === 'candidate-pair' && r.state === 'succeeded') {
          if (r.nominated || !pair) pair = r;
        }
      }
      if (pair) {
        const local = pair.localCandidateId
          ? (stats.get(pair.localCandidateId as string) as RTCStats & Record<string, unknown> | undefined)
          : undefined;
        this.conn.candidateType = (local?.candidateType as string) ?? this.conn.candidateType;
        this.conn.rttMs = Math.round(((pair.currentRoundTripTime as number | undefined) ?? 0) * 1000);
        this.conn.availableOutgoingBitrateBps =
          Math.round((pair.availableOutgoingBitrate as number | undefined) ?? 0);
      }
      this.conn.maxMessageSize = pc.sctp?.maxMessageSize ?? 0;
    } catch {
      // ignore — stats can fail transiently
    }
  }

  // ─── Tick (1 Hz) ─────────────────────────────────────────────────────

  private tick(): void {
    const now = performance.now();
    const dt = Math.max(1, now - this.winTickStart) / 1000;
    this.winTickStart = now;

    let usedHeap: number | null = null;
    const perfMem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    if (perfMem) usedHeap = perfMem.usedJSHeapSize;

    const snap: MetricsSnapshot = {
      ts: Date.now(),
      sendBps: Math.round(this.winSentBytes / dt),
      chunksSent: this.winSentChunks,
      bufferedAvgBytes: this.bufSamples ? Math.round(this.bufSum / this.bufSamples) : 0,
      bufferedEmptyPct: this.bufSamples ? Math.round((this.bufEmpty / this.bufSamples) * 100) : 0,
      bufferedHighPct: this.bufSamples ? Math.round((this.bufHigh / this.bufSamples) * 100) : 0,
      fileReadMs: Math.round(this.winReadMs),
      fileReadOps: this.winReadOps,
      recvBps: Math.round(this.winRecvBytes / dt),
      chunksReceived: this.winRecvChunks,
      opfsWriteMs: Math.round(this.winWriteMs),
      opfsWriteBytes: this.winWriteBytes,
      hashMs: Math.round(this.winHashMs),
      hashBytes: this.winHashBytes,
      workerQueueBytes: this.workerQueueBytes,
      longTasks: this.winLongTasks,
      longTaskMs: Math.round(this.winLongTaskMs),
      uiUpdates: this.winUiUpdates,
      candidateType: this.conn.candidateType,
      rttMs: this.conn.rttMs,
      availableOutgoingBitrateBps: this.conn.availableOutgoingBitrateBps,
      maxMessageSize: this.conn.maxMessageSize,
      usedHeapBytes: usedHeap,
    };
    this.last = snap;

    if (
      this.debug &&
      (snap.sendBps > 0 ||
        snap.recvBps > 0 ||
        snap.longTasks > 0 ||
        this.activeTransfers > 0)
    ) {
      console.log('[Metrics/1s]', snap);
    }

    // reset window counters
    this.winSentBytes = 0;
    this.winSentChunks = 0;
    this.winRecvBytes = 0;
    this.winRecvChunks = 0;
    this.winReadMs = 0;
    this.winReadOps = 0;
    this.winWriteMs = 0;
    this.winWriteBytes = 0;
    this.winHashMs = 0;
    this.winHashBytes = 0;
    this.winLongTasks = 0;
    this.winLongTaskMs = 0;
    this.winUiUpdates = 0;
    this.bufSamples = 0;
    this.bufSum = 0;
    this.bufEmpty = 0;
    this.bufHigh = 0;
  }

  // ─── Public snapshot ─────────────────────────────────────────────────

  snapshot(): MetricsSnapshot | null {
    return this.last;
  }

  /** Rolling-window raw counters since last tick (for bench harness). */
  currentWindow(): { sentBytes: number; recvBytes: number } {
    return { sentBytes: this.winSentBytes, recvBytes: this.winRecvBytes };
  }

  /** Run-level cumulative stage totals (for bench harness diffing). */
  totals(): MetricsTotals {
    return {
      sentBytes: this.totalSentBytes,
      recvBytes: this.totalRecvBytes,
      readMs: Math.round(this.runReadMs),
      hashMs: Math.round(this.runHashMs),
      hashBytes: this.runHashBytes,
      writeMs: Math.round(this.runWriteMs),
      writeBytes: this.runWriteBytes,
      enqueueWaitMs: Math.round(this.runEnqueueWaitMs),
      creditWaitMs: Math.round(this.runCreditWaitMs),
      longTasks: this.runLongTasks,
      longTaskMs: Math.round(this.runLongTaskMs),
      uiUpdates: this.runUiUpdates,
      bufferedAvgBytes: this.runBufSamples ? Math.round(this.runBufSum / this.runBufSamples) : 0,
      bufferedEmptyPct: this.runBufSamples ? Math.round((this.runBufEmpty / this.runBufSamples) * 100) : 0,
      bufferedHighPct: this.runBufSamples ? Math.round((this.runBufHigh / this.runBufSamples) * 100) : 0,
      bufferedSamples: this.runBufSamples,
    };
  }
}

export const metrics = new MetricsCollector();

// Expose for the debug overlay / automated benchmark harness
if (typeof window !== 'undefined') {
  (window as unknown as { __beamdropMetrics: MetricsCollector }).__beamdropMetrics = metrics;
}
