import { create } from 'zustand';
import type { TransferState, TimelineItemType } from '@beamdrop/protocol';
import { generateUUID } from '../core/crypto';

// ─── Timeline Entry Types ───────────────────────────────────────────────────

export interface TimelineEntry {
  id: string;
  type: TimelineItemType;
  timestamp: number;
  direction: 'sent' | 'received' | 'system';
}

export interface FileTransferEntry extends TimelineEntry {
  type: 'file_transfer';
  transferId: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  state: TransferState;
  progress: number;
  speed: number;
  eta: number;
  sha256?: string;
  isFolder: boolean;
  relativePath?: string;
  blobUrl?: string;
  error?: string;
}

export interface TextMessageEntry extends TimelineEntry {
  type: 'text_message';
  text: string;
}

export interface StickerEntry extends TimelineEntry {
  type: 'sticker';
  stickerId: string;
}

export interface SystemEventEntry extends TimelineEntry {
  type: 'system_event';
  event: string;
  detail?: string;
}

export type AnyTimelineEntry = FileTransferEntry | TextMessageEntry | StickerEntry | SystemEventEntry;

// ─── Timeline Store ─────────────────────────────────────────────────────────

interface TimelineState {
  entries: AnyTimelineEntry[];

  // Actions
  addEntry: (entry: AnyTimelineEntry) => void;
  updateTransfer: (transferId: string, update: Partial<FileTransferEntry>) => void;
  addSystemEvent: (event: string, detail?: string) => void;
  clear: () => void;
}

export const useTimelineStore = create<TimelineState>((set) => ({
  entries: [],

  addEntry: (entry) =>
    set((state) => ({
      entries: [...state.entries, entry],
    })),

  updateTransfer: (transferId, update) =>
    set((state) => ({
      entries: state.entries.map((e) =>
        e.type === 'file_transfer' && (e as FileTransferEntry).transferId === transferId
          ? { ...e, ...update }
          : e
      ),
    })),

  addSystemEvent: (event, detail) =>
    set((state) => ({
      entries: [
        ...state.entries,
        {
          id: generateUUID(),
          type: 'system_event' as const,
          timestamp: Date.now(),
          direction: 'system' as const,
          event,
          detail,
        },
      ],
    })),

  clear: () => set({ entries: [] }),
}));
