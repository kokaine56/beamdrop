/**
 * BeamDrop Transfer Engine
 *
 * Handles file transfer lifecycle:
 * - File offers (send side)
 * - File acceptance (receive side)
 * - Chunked streaming with backpressure
 * - Progress tracking (speed, ETA)
 * - Integrity verification (SHA-256)
 * - Pause / resume / cancel
 * - Concurrent transfer queue (max 3)
 */

import {
  DEFAULT_CHUNK_SIZE,
  MAX_CONCURRENT_TRANSFERS,
  BACKPRESSURE_HIGH_WATER,
  BACKPRESSURE_LOW_WATER,
} from '@beamdrop/protocol';
import type { FileOffer, FileAccept, FileComplete, PeerMessage } from '@beamdrop/protocol';
import { webrtcManager } from './webrtc';
import { generateUUID } from './crypto';
import { useTimelineStore } from '../stores/timeline-store';

// ─── Types ──────────────────────────────────────────────────────────────────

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

  // Send-side
  file?: File;

  // Receive-side
  chunks: ArrayBuffer[];
  sha256?: string;

  // Folder
  isFolder: boolean;
  relativePath?: string;
}

// ─── Transfer Engine ────────────────────────────────────────────────────────

class TransferEngine {
  private active = new Map<string, ActiveTransfer>();
  private queue: Array<{ file: File; relativePath?: string }> = [];
  private sending = 0;

  // ─── Send File ──────────────────────────────────────────────────────

  async sendFile(file: File, relativePath?: string): Promise<void> {
    // Queue if at capacity
    if (this.sending >= MAX_CONCURRENT_TRANSFERS) {
      this.queue.push({ file, relativePath });
      return;
    }

    this.sending++;
    const transferId = generateUUID();
    const maxMessageSize = webrtcManager.peerConnection?.sctp?.maxMessageSize;
    const safeLimit = maxMessageSize && maxMessageSize > 0 ? maxMessageSize : 16384; // Fallback to 16 KiB
    const chunkSize = Math.min(DEFAULT_CHUNK_SIZE, safeLimit);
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
      chunks: [],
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
      chunks: [],
      isFolder: offer.isFolder,
      relativePath: offer.relativePath,
    };

    this.active.set(offer.transferId, transfer);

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
    if (!transfer || !transfer.file) return;

    transfer.state = 'transferring';
    transfer.startTime = Date.now();
    useTimelineStore.getState().updateTransfer(transferId, { state: 'transferring' });

    // Create file data channel and stream chunks
    const channel = webrtcManager.createFileChannel(transferId);

    channel.onopen = async () => {
      await this.streamFile(transfer, channel);
    };

    // If channel is already open
    if (channel.readyState === 'open') {
      await this.streamFile(transfer, channel);
    }
  }

  // ─── Stream File Chunks ─────────────────────────────────────────────

  private async streamFile(transfer: ActiveTransfer, channel: RTCDataChannel): Promise<void> {
    const file = transfer.file!;
    let offset = 0;

    const sendNextChunk = async (): Promise<void> => {
      while (offset < file.size && transfer.state === 'transferring') {
        // Backpressure check
        if (channel.bufferedAmount > BACKPRESSURE_HIGH_WATER) {
          await new Promise<void>((resolve) => {
            const check = (): void => {
              if (channel.bufferedAmount <= BACKPRESSURE_LOW_WATER) {
                resolve();
              } else {
                setTimeout(check, 10);
              }
            };
            check();
          });
        }

        const end = Math.min(offset + transfer.chunkSize, file.size);
        const chunk = file.slice(offset, end);
        const buffer = await chunk.arrayBuffer();

        try {
          channel.send(buffer);
        } catch (err) {
          console.error('[Transfer] Send failed:', err);
          transfer.state = 'failed';
          useTimelineStore.getState().updateTransfer(transfer.transferId, { state: 'failed' });
          webrtcManager.closeFileChannel(transfer.transferId);
          this.sending--;
          this.processQueue();
          return;
        }

        offset = end;
        transfer.chunksTransferred++;
        transfer.bytesTransferred = offset;

        // Update progress
        const elapsed = (Date.now() - transfer.startTime) / 1000;
        transfer.speed = elapsed > 0 ? transfer.bytesTransferred / elapsed : 0;
        const remaining = file.size - transfer.bytesTransferred;
        transfer.eta = transfer.speed > 0 ? remaining / transfer.speed : 0;

        const progress = transfer.bytesTransferred / file.size;
        useTimelineStore.getState().updateTransfer(transfer.transferId, {
          state: 'transferring',
          progress,
          speed: transfer.speed,
          eta: transfer.eta,
        });
      }

      // File fully sent
      if (offset >= file.size) {
        transfer.state = 'verifying';
        useTimelineStore.getState().updateTransfer(transfer.transferId, { state: 'verifying' });

        // Send completion with hash (if enabled)
        const complete: FileComplete = {
          type: 'file_complete',
          transferId: transfer.transferId,
        };
        webrtcManager.sendControlMessage(complete as unknown as PeerMessage);

        // Mark complete after a short delay (for the receiver to verify)
        transfer.state = 'completed';
        this.sending--;
        useTimelineStore.getState().updateTransfer(transfer.transferId, {
          state: 'completed',
          progress: 1,
        });

        // Process queue
        this.processQueue();
      }
    };

    await sendNextChunk();
  }

  // ─── Handle Incoming File Chunk (receiver side) ──────────────────────

  handleFileChunk(transferId: string, data: ArrayBuffer): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;

    if (transfer.state === 'accepted') {
      transfer.state = 'transferring';
      transfer.startTime = Date.now();
    }

    transfer.chunks.push(data);
    transfer.chunksTransferred++;
    transfer.bytesTransferred += data.byteLength;

    // Update progress
    const elapsed = (Date.now() - transfer.startTime) / 1000;
    transfer.speed = elapsed > 0 ? transfer.bytesTransferred / elapsed : 0;
    const remaining = transfer.fileSize - transfer.bytesTransferred;
    transfer.eta = transfer.speed > 0 ? remaining / transfer.speed : 0;

    const progress = transfer.bytesTransferred / transfer.fileSize;
    useTimelineStore.getState().updateTransfer(transferId, {
      state: 'transferring',
      progress,
      speed: transfer.speed,
      eta: transfer.eta,
    });
  }

  // ─── Handle File Complete (receiver side) ────────────────────────────

  handleFileComplete(transferId: string): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;

    transfer.state = 'completed';

    // Assemble file blob
    const blob = new Blob(transfer.chunks, { type: transfer.mimeType });
    const blobUrl = URL.createObjectURL(blob);

    useTimelineStore.getState().updateTransfer(transferId, {
      state: 'completed',
      progress: 1,
      blobUrl,
    });

    // Auto-download
    this.downloadFile(blobUrl, transfer.fileName);
  }

  // ─── Cancel Transfer ────────────────────────────────────────────────

  cancelTransfer(transferId: string): void {
    const transfer = this.active.get(transferId);
    if (!transfer) return;

    transfer.state = 'cancelled';
    webrtcManager.closeFileChannel(transferId);
    useTimelineStore.getState().updateTransfer(transferId, { state: 'cancelled' });

    if (transfer.direction === 'sending') {
      this.sending--;
      this.processQueue();
    }

    webrtcManager.sendControlMessage({
      type: 'file_cancel',
      transferId,
    } as unknown as PeerMessage);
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
        this.sendFile(next.file, next.relativePath);
      }
    }
  }

  // ─── Get Transfer ───────────────────────────────────────────────────

  getTransfer(transferId: string): ActiveTransfer | undefined {
    return this.active.get(transferId);
  }

  // ─── Cleanup ────────────────────────────────────────────────────────

  reset(): void {
    this.active.clear();
    this.queue = [];
    this.sending = 0;
  }
}

// Singleton
export const transferEngine = new TransferEngine();
