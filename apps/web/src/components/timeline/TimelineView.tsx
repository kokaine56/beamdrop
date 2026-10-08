import React, { useRef, useEffect, useState, useMemo } from 'react';
import { clsx } from 'clsx';
import {
  ArrowUpDown,
  Check,
  Copy,
  ChevronDown,
  Folder,
  FileText,
} from 'lucide-react';
import {
  useTimelineStore,
  type AnyTimelineEntry,
  type FileTransferEntry,
  type TextMessageEntry,
  type StickerEntry,
  type SystemEventEntry,
} from '../../stores/timeline-store';
import { FileCard } from '../transfer/FileCard';
import { FolderCard } from '../transfer/FolderCard';
import { Lightbox } from '../transfer/Lightbox';
import { Button } from '../../ui';
import { formatTimestamp } from '../../core/format';
import { useToast } from '../../ui/Toast';

export interface TimelineViewProps {
  peerName?: string;
  onSelectFiles?: () => void;
  onSelectFolder?: () => void;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  peerName = 'peer',
  onSelectFiles,
  onSelectFolder,
}) => {
  const { entries } = useTimelineStore();
  const { toast } = useToast();
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [previewEntry, setPreviewEntry] = useState<FileTransferEntry | null>(null);
  const [userScrolledUp, setUserScrolledUp] = useState(false);

  // Group folder entries so multi-file folder drops are rendered into a single FolderCard
  const processedEntries = useMemo(() => {
    const list: (AnyTimelineEntry | { type: 'grouped_folder'; id: string; folderName: string; files: FileTransferEntry[]; timestamp: number })[] = [];
    const folderBuckets = new Map<string, FileTransferEntry[]>();

    for (const item of entries) {
      if (item.type === 'file_transfer') {
        const file = item as FileTransferEntry;
        if (file.isFolder || (file.relativePath && file.relativePath.includes('/'))) {
          const folderName = (file.relativePath || '').split('/')[0] || 'Folder';
          if (!folderBuckets.has(folderName)) {
            folderBuckets.set(folderName, []);
            list.push({
              type: 'grouped_folder',
              id: `folder-${folderName}`,
              folderName,
              files: folderBuckets.get(folderName)!,
              timestamp: file.timestamp,
            });
          }
          folderBuckets.get(folderName)!.push(file);
          continue;
        }
      }
      list.push(item);
    }
    return list;
  }, [entries]);

  // Auto-scroll only when a NEW entry appears (not on every progress tick
  // of existing entries) — with hundreds of entries the smooth scroll
  // animation on each store update was a major main-thread cost.
  const lastEntryId = processedEntries[processedEntries.length - 1]?.id;
  useEffect(() => {
    if (!userScrolledUp) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [lastEntryId, userScrolledUp]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setUserScrolledUp(!isAtBottom);
  };

  const scrollToBottom = () => {
    setUserScrolledUp(false);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: 'Message copied', type: 'info' });
    } catch {
      // ignore
    }
  };

  // Collect all media items for lightbox navigation
  const mediaItems = useMemo(
    () => entries.filter((e): e is FileTransferEntry => e.type === 'file_transfer'),
    [entries]
  );

  return (
    <>
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 w-full overflow-y-auto overscroll-contain px-4 sm:px-6 py-6 select-text"
      >
        <div className="max-w-[760px] mx-auto min-h-full flex flex-col justify-end space-y-4">
          {/* Empty Connected State */}
          {processedEntries.length === 0 ? (
            <div className="my-auto py-12 flex flex-col items-center justify-center text-center select-none animate-in fade-in duration-200">
              <div className="w-14 h-14 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-muted)] flex items-center justify-center mb-4">
                <ArrowUpDown size={28} strokeWidth={1.75} />
              </div>
              <h2 className="text-[17px] font-semibold text-[var(--text)]">You’re connected</h2>
              <p className="text-[13px] text-[var(--text-muted)] max-w-[280px] sm:max-w-xs mt-1.5 leading-relaxed">
                Drop files here, paste from clipboard, or tap <span className="font-semibold text-[var(--text)]">+</span> to send to {peerName}.
              </p>

              {/* Desktop action buttons */}
              <div className="hidden sm:flex items-center gap-2.5 mt-5">
                <Button variant="secondary" size="sm" icon={<FileText size={14} />} onClick={onSelectFiles}>
                  Send Files
                </Button>
                <Button variant="secondary" size="sm" icon={<Folder size={14} />} onClick={onSelectFolder}>
                  Send Folder
                </Button>
              </div>
            </div>
          ) : (
            processedEntries.map((item, idx) => {
              // 30 minute date separator logic
              const prev = processedEntries[idx - 1];
              const showSeparator = prev && item.timestamp - prev.timestamp > 30 * 60 * 1000;

              return (
                <React.Fragment key={item.id}>
                  {showSeparator && (
                    <div className="flex justify-center my-4 select-none">
                      <span className="text-[11px] font-medium text-[var(--text-muted)] bg-[var(--surface-2)] px-2.5 py-0.5 rounded-full border border-[var(--border)]">
                        {formatTimestamp(item.timestamp)}
                      </span>
                    </div>
                  )}

                  {/* 1. Grouped Folder */}
                  {item.type === 'grouped_folder' && (
                    <div className="flex justify-center w-full">
                      <FolderCard
                        folderName={(item as any).folderName}
                        files={(item as any).files}
                        peerName={peerName}
                      />
                    </div>
                  )}

                  {/* 2. File Card */}
                  {item.type === 'file_transfer' && (
                    <div
                      className={clsx(
                        'flex w-full',
                        (item as FileTransferEntry).direction === 'sent' ? 'justify-end' : 'justify-start'
                      )}
                    >
                      <FileCard
                        entry={item as FileTransferEntry}
                        peerName={peerName}
                        onPreview={setPreviewEntry}
                      />
                    </div>
                  )}

                  {/* 3. Text Message Bubble */}
                  {item.type === 'text_message' && (
                    <div
                      className={clsx(
                        'flex w-full group',
                        (item as TextMessageEntry).direction === 'sent' ? 'justify-end' : 'justify-start'
                      )}
                    >
                      <div
                        className={clsx(
                          'relative max-w-[82%] sm:max-w-[560px] p-3 rounded-[var(--r-lg)] space-y-1 shadow-xs transition-colors',
                          (item as TextMessageEntry).direction === 'sent'
                            ? 'bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--text)] rounded-br-[var(--r-sm)]'
                            : 'bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] rounded-bl-[var(--r-sm)]'
                        )}
                      >
                        <p className="text-[14px] leading-relaxed break-word whitespace-pre-wrap select-text">
                          {(item as TextMessageEntry).text}
                        </p>

                        <div className="flex items-center justify-end gap-1.5 text-[11px] text-[var(--text-muted)] select-none pt-0.5 font-mono tabular-nums">
                          <span>{formatTimestamp(item.timestamp)}</span>
                          {(item as TextMessageEntry).direction === 'sent' && (
                            <Check size={11} strokeWidth={2.5} className="text-[var(--accent)]" />
                          )}
                          <button
                            type="button"
                            aria-label="Copy message text"
                            onClick={() => handleCopyText((item as TextMessageEntry).text)}
                            className="opacity-0 group-hover:opacity-100 transition-opacity ml-1 hover:text-[var(--text)] cursor-pointer"
                          >
                            <Copy size={11} />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 4. Sticker / Reaction */}
                  {item.type === 'sticker' && (
                    <div
                      className={clsx(
                        'flex w-full select-none',
                        (item as StickerEntry).direction === 'sent' ? 'justify-end' : 'justify-start'
                      )}
                    >
                      <div className="text-[48px] sm:text-[56px] leading-none py-1 filter drop-shadow-sm transition-transform hover:scale-110">
                        {(item as StickerEntry).stickerId}
                      </div>
                    </div>
                  )}

                  {/* 5. System Event Pill */}
                  {item.type === 'system_event' && (
                    <div className="flex justify-center my-1 select-none">
                      <div className="text-[11px] text-[var(--text-muted)] bg-[var(--surface-2)]/60 border border-[var(--border)]/60 px-3 py-1 rounded-[var(--r-pill)] flex items-center gap-1.5">
                        <span className="font-medium text-[var(--text)]">
                          {(item as SystemEventEntry).event}
                        </span>
                        {(item as SystemEventEntry).detail && (
                          <span>· {(item as SystemEventEntry).detail}</span>
                        )}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })
          )}

          {/* Bottom Anchor for Auto-scroll */}
          <div ref={bottomRef} className="h-2 shrink-0" />
        </div>
      </div>

      {/* "↓ New" chip when user has scrolled up */}
      {userScrolledUp && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="fixed bottom-20 right-6 z-40 bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] shadow-lg px-3 py-1.5 rounded-full text-[12px] font-medium flex items-center gap-1.5 cursor-pointer hover:bg-[var(--surface)] transition-all animate-in fade-in slide-in-from-bottom-2 select-none"
        >
          <ChevronDown size={14} />
          <span>New messages</span>
        </button>
      )}

      {/* Lightbox Modal */}
      <Lightbox
        entry={previewEntry}
        items={mediaItems}
        onClose={() => setPreviewEntry(null)}
        onNavigate={setPreviewEntry}
      />
    </>
  );
};
