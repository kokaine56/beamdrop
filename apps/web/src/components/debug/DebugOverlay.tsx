import React, { useEffect, useState } from 'react';
import { metrics, type MetricsSnapshot } from '../../core/metrics';

const fmtMBps = (bps: number) => `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
const fmtMB = (bytes: number | null) => (bytes == null ? 'n/a' : `${(bytes / (1024 * 1024)).toFixed(0)} MB`);

/**
 * Live metrics panel, mounted only when the page is opened with ?debug=1.
 * Refreshes once per second (same cadence as the console [Metrics/1s] log).
 */
export const DebugOverlay: React.FC = () => {
  const [snap, setSnap] = useState<MetricsSnapshot | null>(null);

  useEffect(() => {
    metrics.start();
    const timer = setInterval(() => setSnap(metrics.snapshot()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!snap) return null;

  const line = (label: string, value: string) => (
    <div className="flex justify-between gap-3">
      <span className="text-[#7dd3fc]">{label}</span>
      <span className="text-[#e2e8f0] tabular-nums">{value}</span>
    </div>
  );

  return (
    <div
      className="fixed bottom-2 left-2 z-[9999] pointer-events-none select-none rounded-md border border-white/15 bg-black/85 px-3 py-2 font-mono text-[11px] leading-[1.45] shadow-xl backdrop-blur-sm"
      data-testid="debug-overlay"
    >
      <div className="mb-1 font-semibold text-[#facc15]">BeamDrop metrics (1s)</div>
      {line('send', `${fmtMBps(snap.sendBps)} · ${snap.chunksSent} chk/s`)}
      {line('buffer', `avg ${fmtMB(snap.bufferedAvgBytes)} · empty ${snap.bufferedEmptyPct}% · ≥hi ${snap.bufferedHighPct}%`)}
      {line('file-read', `${snap.fileReadMs} ms (${snap.fileReadOps} reads)`)}
      {line('recv', `${fmtMBps(snap.recvBps)} · ${snap.chunksReceived} chk/s`)}
      {line('opfs', `${snap.opfsWriteMs} ms · ${fmtMB(snap.opfsWriteBytes)}`)}
      {line('hash', `${snap.hashMs} ms · ${fmtMB(snap.hashBytes)}`)}
      {line('worker-q', fmtMB(snap.workerQueueBytes))}
      {line('long-tasks', `${snap.longTasks} · ${snap.longTaskMs} ms`)}
      {line('ui-updates', `${snap.uiUpdates}/s`)}
      {line('path', `${snap.candidateType} · rtt ${snap.rttMs} ms`)}
      {line('aob', snap.availableOutgoingBitrateBps ? fmtMBps(snap.availableOutgoingBitrateBps) : 'n/a')}
      {line('maxMsg', fmtMB(snap.maxMessageSize))}
      {line('heap', fmtMB(snap.usedHeapBytes))}
    </div>
  );
};
