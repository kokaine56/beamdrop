/**
 * Message contracts between the main thread and the transfer workers.
 *
 * Sender worker: reads file blocks, hashes them (optional), packetizes with
 * 4-byte index headers and hands batches to the main thread with transferable
 * ArrayBuffers (zero-copy).
 *
 * Receiver worker: writes received packets into an OPFS file with sync access
 * handles (zero-copy, index-addressed) and computes SHA-256 inline when the
 * arrival order permits it, falling back to a single read-back pass.
 */

export type SenderInMsg =
  | { type: 'start'; transferId: string; file: File; chunkSize: number; blockSize: number; hash: boolean }
  | { type: 'credit'; transferId: string; count: number }
  | { type: 'cancel'; transferId: string };

export type SenderOutMsg =
  | {
      type: 'batch';
      transferId: string;
      packets: ArrayBuffer[];
      bytes: number;
      firstIndex: number;
      readMs: number;
      hashMs: number;
      creditWaitMs: number;
      done: boolean;
      sha256?: string;
    }
  | { type: 'error'; transferId: string; message: string };

export type ReceiverInMsg =
  | { type: 'start'; transferId: string; name: string; chunkSize: number; totalChunks: number; fileSize: number; hash: boolean }
  | { type: 'chunks'; transferId: string; packets: ArrayBuffer[] }
  | { type: 'finish'; transferId: string }
  | { type: 'cancel'; transferId: string };

export type ReceiverOutMsg =
  | { type: 'ready'; transferId: string }
  | { type: 'stats'; transferId: string; wroteBytes: number; writeMs: number; pendingHashBytes: number }
  | { type: 'done'; transferId: string; name: string; sha256?: string; hashMs: number; writeMs: number; flushMs?: number; openMs?: number; wroteBytes: number }
  | { type: 'error'; transferId: string; message: string; phase: 'start' | 'run' };
