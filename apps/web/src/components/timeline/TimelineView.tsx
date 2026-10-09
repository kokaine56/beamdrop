import React, { useRef, useEffect, useState, useMemo } from 'react';
import { clsx } from 'clsx';
import {
  Check,
  Copy,
  ChevronDown,
} from 'lucide-react';
import {
  useTimelineStore,
  type AnyTimelineEntry,
  type FileTransferEntry,
  type TextMessageEntry,
  type StickerEntry,
} from '../../stores/timeline-store';
import { FileCard } from '../transfer/FileCard';
import { FolderCard } from '../transfer/FolderCard';
import { Lightbox } from '../transfer/Lightbox';
import { PeerStatusCard } from '../layout/PeerStatusCard';
import { MobileSendPanel } from '../transfer/MobileSendPanel';
import { formatTimestamp } from '../../core/format';
import { useToast } from '../../ui/Toast';

export interface TimelineViewProps {
  peerName?: string;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  peerName = 'peer',
}) => {
  const { entries } = useTimelineStore();
  const { toast } = useToast();
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [previewEntry, setPreviewEntry] = useState<FileTransferEntry | null>(null);
  const [userScrolledUp, setUserScrolledUp] = useState(false);

  // Filter out system events from polluting the file transfer timeline
  const nonSystemEntries = useMemo(() => {
    return entries.filter((e) => e.type !== 'system_event');
  }, [entries]);

  // Group folder entries so multi-file folder drops are rendered into a single FolderCard
  const processedEntries = useMemo(() => {
    const list: (
      | AnyTimelineEntry
      | { type: 'grouped_folder'; id: string; folderName: string; files: FileTransferEntry[]; timestamp: number }
    )[] = [];
    const folderBuckets = new Map<string, FileTransferEntry[]>();

    for (const item of nonSystemEntries) {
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
  }, [nonSystemEntries]);

  // Total transfers count
  const transferCount = useMemo(() => {
    return processedEntries.filter(
      (e) => e.type === 'file_transfer' || e.type === 'grouped_folder'
    ).length;
  }, [processedEntries]);

  // Auto-scroll when a new entry is added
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
        className="flex-1 w-full overflow-y-auto overscroll-contain py-4 select-text box-border"
        style={{
          paddingLeft: 'max(16px, env(safe-area-inset-left))',
          paddingRight: 'max(16px, env(safe-area-inset-right))',
        }}
      >
        <div className="w-full max-w-[720px] mx-auto flex flex-col space-y-4 box-border">
          {/* Top Controls: Active Peer Row + Send Area (Consistent across Mobile & Desktop) */}
          <div className="space-y-3 shrink-0">
            <PeerStatusCard />
            <MobileSendPanel peerName={peerName} />
          </div>

          {/* Transfers Section Header */}
          <div className="pt-1 flex items-center justify-between border-b border-[var(--border)] pb-2 select-none">
            <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              Transfers {transferCount > 0 ? `· ${transferCount}` : ''}
            </span>
          </div>

          {/* Transfer List Stream */}
          <div className="flex flex-col space-y-2.5 min-h-0">
            {processedEntries.length === 0 ? (
              /* Compact Minimalist Empty State */
              <div className="py-7 px-4 rounded-[var(--r-md)] bg-[var(--surface)] border border-[var(--border)] text-center select-none">
                <p className="text-[13px] font-medium text-[var(--text)]">
                  No transfers yet
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Files sent or received will appear here.
                </p>
              </div>
            ) : (
              processedEntries.map((item, idx) => {
                // 30 minute date separator logic
                const prev = processedEntries[idx - 1];
                const showSeparator = prev && item.timestamp - prev.timestamp > 30 * 60 * 1000;

                return (
                  <React.Fragment key={item.id}>
                    {showSeparator && (
                      <div className="flex justify-center my-2 select-none">
                        <span className="text-[10px] font-medium text-[var(--text-muted)] bg-[var(--surface-2)] px-2.5 py-0.5 rounded-full border border-[var(--border)]">
                          {formatTimestamp(item.timestamp)}
                        </span>
                      </div>
                    )}

                    {/* 1. Grouped Folder */}
                    {item.type === 'grouped_folder' && (
                      <div className="w-full">
                        <FolderCard
                          folderName={(item as any).folderName}
                          files={(item as any).files}
                          peerName={peerName}
                        />
                      </div>
                    )}

                    {/* 2. File Card */}
                    {item.type === 'file_transfer' && (
                      <div className="w-full">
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
                            'relative max-w-[85%] sm:max-w-[480px] p-2.5 sm:p-3 rounded-[var(--r-md)] space-y-1 shadow-xs transition-colors',
                            (item as TextMessageEntry).direction === 'sent'
                              ? 'bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--text)] rounded-br-[var(--r-sm)]'
                              : 'bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] rounded-bl-[var(--r-sm)]'
                          )}
                        >
                          <p className="text-[13px] sm:text-[14px] leading-relaxed break-word whitespace-pre-wrap select-text">
                            {(item as TextMessageEntry).text}
                          </p>

                          <div className="flex items-center justify-end gap-1.5 text-[10px] text-[var(--text-muted)] select-none pt-0.5 font-mono tabular-nums">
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
                              <Copy size={10} />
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
                        <div className="text-[32px] sm:text-[38px] leading-none py-1 filter drop-shadow-sm transition-transform hover:scale-110">
                          {(item as StickerEntry).stickerId}
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </div>

          {/* Bottom spacing anchor to ensure last transfer card clears bottom dock */}
          <div ref={bottomRef} className="h-3 shrink-0" />
        </div>
      </div>

      {/* "↓ New" chip when user has scrolled up */}
      {userScrolledUp && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="fixed bottom-20 right-6 z-40 bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] shadow-lg px-3 py-1.5 rounded-full text-[12px] font-medium flex items-center gap-1.5 cursor-pointer hover:bg-[var(--surface)] transition-all animate-in fade-in select-none"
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
