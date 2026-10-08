/**
 * BeamDrop sender worker.
 *
 * Reads the file in large blocks (aligned to chunk-size multiples), keeps one
 * batch precomputed while the main thread is still sending the previous one
 * (credit-based flow control), hashes the blocks in order when requested and
 * hands packetized batches to the main thread via transferable ArrayBuffers.
 *
 * Per block the payload is copied exactly once (block → packet). The main
 * thread only stripes packets over the data channels with watermark
 * backpressure.
 */

import { createSHA256, type IHasher } from 'hash-wasm';
import type { SenderInMsg, SenderOutMsg } from './messages';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<SenderInMsg>) => void) | null;
  postMessage(msg: SenderOutMsg, transfer?: Transferable[]): void;
};

interface SenderJob {
  file: File;
  chunkSize: number;
  chunksPerBlock: number;
  offset: number;
  index: number;
  hash: boolean;
  hasher: IHasher | null;
  credits: number;
  creditWaiters: Array<() => void>;
  readMs: number;
  hashMs: number;
  creditWaitMs: number;
  canceled: boolean;
}

const jobs = new Map<string, SenderJob>();

function waitForCredit(job: SenderJob): Promise<void> {
  return new Promise((resolve) => job.creditWaiters.push(resolve));
}

function wakeWaiters(job: SenderJob): void {
  const waiters = job.creditWaiters.splice(0);
  for (const wake of waiters) wake();
}

ctx.onmessage = (e) => {
  const msg = e.data;
  switch (msg.type) {
    case 'start': {
      const chunksPerBlock = Math.max(1, Math.floor(msg.blockSize / msg.chunkSize));
      const job: SenderJob = {
        file: msg.file,
        chunkSize: msg.chunkSize,
        chunksPerBlock,
        offset: 0,
        index: 0,
        hash: msg.hash,
        hasher: null,
        credits: 0,
        creditWaiters: [],
        readMs: 0,
        hashMs: 0,
        creditWaitMs: 0,
        canceled: false,
      };
      jobs.set(msg.transferId, job);
      void run(msg.transferId, job);
      break;
    }
    case 'credit': {
      const job = jobs.get(msg.transferId);
      if (job) {
        job.credits += msg.count;
        wakeWaiters(job);
      }
      break;
    }
    case 'cancel': {
      const job = jobs.get(msg.transferId);
      if (job) {
        job.canceled = true;
        wakeWaiters(job);
        jobs.delete(msg.transferId);
      }
      break;
    }
  }
};

async function run(transferId: string, job: SenderJob): Promise<void> {
  try {
    if (job.hash) {
      job.hasher = await createSHA256();
      if (job.canceled) return;
    }

    const { file, chunkSize, chunksPerBlock } = job;
    const blockBytes = chunksPerBlock * chunkSize;

    while (!job.canceled) {
      // Flow control: the main thread grants a credit once it has fully
      // enqueued a batch. The main thread seeds the worker with an initial
      // credit count (default 4) so several batches pipeline ahead of time.
      const creditWaitStart = performance.now();
      while (job.credits <= 0 && !job.canceled) {
        await waitForCredit(job);
      }
      job.creditWaitMs += performance.now() - creditWaitStart;
      if (job.canceled) return;

      const bytes = Math.min(blockBytes, file.size - job.offset);
      const nChunks = Math.max(1, Math.ceil(bytes / chunkSize));

      const readStart = performance.now();
      const block = await file.slice(job.offset, job.offset + bytes).arrayBuffer();
      job.readMs += performance.now() - readStart;
      if (job.canceled) return;

      const packets: ArrayBuffer[] = new Array(nChunks);
      const firstIndex = job.index;
      for (let c = 0; c < nChunks; c++) {
        const cs = Math.min(chunkSize, bytes - c * chunkSize);
        const packet = new Uint8Array(4 + cs);
        new DataView(packet.buffer).setUint32(0, job.index, false);
        packet.set(new Uint8Array(block, c * chunkSize, cs), 4);
        packets[c] = packet.buffer;
        job.index++;
      }

      if (job.hasher) {
        const hashStart = performance.now();
        job.hasher.update(new Uint8Array(block));
        job.hashMs += performance.now() - hashStart;
      }

      job.offset += bytes;
      job.credits--;

      const done = job.offset >= file.size;
      let sha256: string | undefined;
      if (done && job.hasher) {
        const digestStart = performance.now();
        sha256 = job.hasher.digest('hex');
        job.hashMs = performance.now() - digestStart + job.hashMs;
      }

      ctx.postMessage(
        {
          type: 'batch',
          transferId,
          packets,
          bytes,
          firstIndex,
          readMs: job.readMs,
          hashMs: job.hashMs,
          creditWaitMs: job.creditWaitMs,
          done,
          sha256,
        },
        packets
      );

      if (done) {
        jobs.delete(transferId);
        return;
      }
    }
  } catch (err) {
    ctx.postMessage({ type: 'error', transferId, message: String(err) });
    jobs.delete(transferId);
  }
}
