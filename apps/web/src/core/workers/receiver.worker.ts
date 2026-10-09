/**
 * BeamDrop receiver worker.
 *
 * Writes received packets straight into an origin-private file system (OPFS)
 * file using sync access handles — index-addressed, so out-of-order arrival
 * is fine. The 4-byte header is skipped with a Uint8Array view, so no payload
 * copy happens on either the main thread or here.
 *
 * SHA-256 is computed inline while chunks are contiguous (arrival order over
 * two unordered SCTP streams is nearly monotonic, so the reorder window stays
 * tiny). If the reorder window ever grows past HASH_PENDING_MAX_BYTES the
 * worker switches to a single read-back pass after the transfer.
 */

import { createSHA256, type IHasher } from 'hash-wasm';
import { HASH_PENDING_MAX_BYTES } from '@beamdrop/protocol';
import { getOpfsDir, getOpfsFile, type OpfsSyncAccessHandle } from '../opfs';
import type { ReceiverInMsg, ReceiverOutMsg } from './messages';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<ReceiverInMsg>) => void) | null;
  postMessage(msg: ReceiverOutMsg, transfer?: Transferable[]): void;
};

interface ReceiverJob {
  handle: OpfsSyncAccessHandle;
  name: string;
  chunkSize: number;
  totalChunks: number;
  fileSize: number;
  hasher: IHasher | null;
  hashFallback: boolean;
  expect: number;
  pending: Map<number, Uint8Array>;
  pendingBytes: number;
  wroteBytes: number;
  writeMs: number;
  hashMs: number;
  flushMs: number;
  openMs: number;
  chunksSinceStats: number;
  canceled: boolean;
}

const jobs = new Map<string, ReceiverJob>();
let sweepDone = false;

ctx.onmessage = (e) => {
  const msg = e.data;
  switch (msg.type) {
    case 'start':
      void start(msg);
      break;
    case 'chunks': {
      const job = jobs.get(msg.transferId);
      if (job) writePackets(msg.transferId, job, msg.packets);
      break;
    }
    case 'finish': {
      const job = jobs.get(msg.transferId);
      if (job) void finish(msg.transferId, job);
      break;
    }
    case 'cancel': {
      const job = jobs.get(msg.transferId);
      if (job) {
        job.canceled = true;
        jobs.delete(msg.transferId);
        cleanup(job);
      }
      break;
    }
  }
};

async function start(msg: Extract<ReceiverInMsg, { type: 'start' }>): Promise<void> {
  let diagDir: unknown = null;
  try {
    const dir = await getOpfsDir(true);
    diagDir = dir;
    if (typeof dir.getFileHandle !== 'function') {
      const d = dir as { constructor?: { name?: string } } | null;
      throw new Error(
        `OPFS dir is not a directory handle (ctor=${d?.constructor?.name ?? typeof d}, ` +
          `keys=${dir ? Object.keys(dir as object).slice(0, 8).join(',') : 'none'}, ` +
          `proto=${dir ? Object.getOwnPropertyNames(Object.getPrototypeOf(dir) || {}).slice(0, 12).join(',') : 'none'})`
      );
    }

    // Sweep files left over from previous page loads: their blob URLs are
    // already dead (blob URLs never survive a navigation), so the files can
    // only waste quota. Runs once per page load, before the first receive.
    if (!sweepDone) {
      sweepDone = true;
      try {
        for await (const entry of dir.values()) {
          if (entry.kind === 'file') {
            try {
              await dir.removeEntry(entry.name);
            } catch {
              // may be locked by another tab — ignore
            }
          }
        }
      } catch {
        // iteration unsupported — ignore
      }
    }

    const fileHandle = await getOpfsFile(dir, msg.name, true);
    const openStart = performance.now();
    const handle = await fileHandle.createSyncAccessHandle();
    try {
      handle.truncate(msg.fileSize);
    } catch (truncErr: unknown) {
      const errName = (truncErr as { name?: string })?.name;
      if (errName === 'QuotaExceededError') {
        throw new Error(`Insufficient browser storage quota (QuotaExceededError: cannot allocate ${msg.fileSize} bytes)`);
      }
      // On platforms where large pre-allocation throws (e.g. mobile flash limitations),
      // writes at offset dynamically extend the file, and truncate() in finish() sets final length.
      console.warn('[ReceiverWorker] pre-allocation truncate skipped, will extend dynamically:', truncErr);
    }
    const openMs = performance.now() - openStart;

    const job: ReceiverJob = {
      handle,
      name: msg.name,
      chunkSize: msg.chunkSize,
      totalChunks: msg.totalChunks,
      fileSize: msg.fileSize,
      hasher: null,
      hashFallback: false,
      expect: 0,
      pending: new Map(),
      pendingBytes: 0,
      wroteBytes: 0,
      writeMs: 0,
      hashMs: 0,
      flushMs: 0,
      openMs,
      chunksSinceStats: 0,
      canceled: false,
    };
    jobs.set(msg.transferId, job);

    if (msg.hash) {
      job.hasher = await createSHA256();
    }

    if (jobs.get(msg.transferId) !== job || job.canceled) {
      // canceled while initializing
      cleanup(job);
      return;
    }

    ctx.postMessage({ type: 'ready', transferId: msg.transferId });
  } catch (err) {
    jobs.delete(msg.transferId);
    const d = diagDir as { constructor?: { name?: string } } | null;
    let detail = String(err);
    if (err instanceof Error) {
      detail = err.message;
    } else {
      detail = `dir=${d?.constructor?.name ?? typeof diagDir} getFileHandle=${typeof (diagDir as { getFileHandle?: unknown } | null)?.getFileHandle} (${String(err)})`;
    }
    ctx.postMessage({
      type: 'error',
      transferId: msg.transferId,
      message: detail,
      phase: 'start',
    });
  }
}

function writePackets(transferId: string, job: ReceiverJob, packets: ArrayBuffer[]): void {
  try {
    for (const packet of packets) {
      if (packet.byteLength < 4) continue;
      const index = new DataView(packet, 0, 4).getUint32(0, false);
      if (index >= job.totalChunks) continue;

      const payload = new Uint8Array(packet, 4);
      const writeStart = performance.now();
      job.handle.write(payload, { at: index * job.chunkSize });
      job.writeMs += performance.now() - writeStart;
      job.wroteBytes += payload.byteLength;

      if (job.hasher) {
        job.pending.set(index, payload);
        job.pendingBytes += payload.byteLength;
        while (job.pending.has(job.expect)) {
          const view = job.pending.get(job.expect)!;
          const hashStart = performance.now();
          job.hasher.update(view);
          job.hashMs += performance.now() - hashStart;
          job.pending.delete(job.expect);
          job.pendingBytes -= view.byteLength;
          job.expect++;
        }
        if (job.pendingBytes > HASH_PENDING_MAX_BYTES) {
          // Reorder window too large — drop inline hashing, read back later.
          job.pending.clear();
          job.pendingBytes = 0;
          job.hasher = null;
          job.hashFallback = true;
        }
      }

      job.chunksSinceStats++;
      if (job.chunksSinceStats >= 64) {
        job.chunksSinceStats = 0;
        ctx.postMessage({
          type: 'stats',
          transferId,
          wroteBytes: job.wroteBytes,
          writeMs: job.writeMs,
          pendingHashBytes: job.pendingBytes,
        });
      }
    }
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      transferId,
      message: String(err),
      phase: 'run',
    });
  }
}

async function finish(transferId: string, job: ReceiverJob): Promise<void> {
  try {
    if (job.canceled || jobs.get(transferId) !== job) return;

    // Inline hash may be incomplete if the reorder window overflowed (or the
    // last chunk never made it contiguous) — fall back to one read-back pass.
    if (job.hasher && (job.hashFallback || job.expect < job.totalChunks)) {
      job.hasher = null;
      job.hashFallback = true;
    }
    if (job.hashFallback) {
      const hasher = await createSHA256();
      const buf = new ArrayBuffer(4 * 1024 * 1024);
      let pos = 0;
      while (pos < job.fileSize) {
        const want = Math.min(buf.byteLength, job.fileSize - pos);
        const got = job.handle.read(new Uint8Array(buf, 0, want), { at: pos });
        if (got <= 0) break;
        const hashStart = performance.now();
        hasher.update(new Uint8Array(buf, 0, got));
        job.hashMs += performance.now() - hashStart;
        pos += got;
      }
      job.hasher = hasher;
    }

    if (job.canceled || jobs.get(transferId) !== job) return;

    let sha256: string | undefined;
    if (job.hasher) {
      sha256 = job.hasher.digest('hex');
    }

    const flushStart = performance.now();
    job.handle.truncate(job.fileSize);
    job.handle.flush();
    job.handle.close();
    job.flushMs = performance.now() - flushStart;
    jobs.delete(transferId);

    ctx.postMessage({
      type: 'done',
      transferId,
      name: job.name,
      sha256,
      hashMs: job.hashMs,
      writeMs: job.writeMs,
      flushMs: job.flushMs,
      openMs: job.openMs,
      wroteBytes: job.wroteBytes,
    });
  } catch (err) {
    jobs.delete(transferId);
    try {
      job.handle.close();
    } catch {
      // ignore
    }
    ctx.postMessage({
      type: 'error',
      transferId,
      message: String(err),
      phase: 'run',
    });
  }
}

function cleanup(job: ReceiverJob): void {
  try {
    job.handle.close();
  } catch {
    // ignore
  }
  void (async () => {
    try {
      const dir = await getOpfsDir(false);
      await dir.removeEntry(job.name);
    } catch {
      // ignore
    }
  })();
}
