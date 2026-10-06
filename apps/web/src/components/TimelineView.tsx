import { motion } from 'framer-motion';
import type { AnyTimelineEntry, FileTransferEntry, TextMessageEntry, StickerEntry, SystemEventEntry } from '../stores/timeline-store';

interface TimelineViewProps {
  entries: AnyTimelineEntry[];
}

export function TimelineView({ entries }: TimelineViewProps) {
  return (
    <div className="space-y-2">
      {entries.map((entry, index) => (
        <motion.div
          key={entry.id}
          initial={{ opacity: 0, y: 15, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.3, delay: index * 0.03 }}
          className="timeline-item"
        >
          {entry.type === 'file_transfer' && <FileTransferCard entry={entry as FileTransferEntry} />}
          {entry.type === 'text_message' && <TextMessageCard entry={entry as TextMessageEntry} />}
          {entry.type === 'sticker' && <StickerCard entry={entry as StickerEntry} />}
          {entry.type === 'system_event' && <SystemEventCard entry={entry as SystemEventEntry} />}
        </motion.div>
      ))}
    </div>
  );
}

// ─── File Transfer Card ─────────────────────────────────────────────────────

function FileTransferCard({ entry }: { entry: FileTransferEntry }) {
  const isSent = entry.direction === 'sent';
  const progress = Math.round(entry.progress * 100);

  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const formatSpeed = (bytesPerSec: number): string => {
    if (bytesPerSec < 1024) return `${bytesPerSec.toFixed(0)} B/s`;
    if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  };

  const formatEta = (seconds: number): string => {
    if (seconds < 60) return `${Math.ceil(seconds)}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.ceil(seconds % 60)}s`;
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  };

  const getFileIcon = (mimeType: string): string => {
    if (mimeType.startsWith('image/')) return '🖼️';
    if (mimeType.startsWith('video/')) return '🎬';
    if (mimeType.startsWith('audio/')) return '🎵';
    if (mimeType.includes('pdf')) return '📄';
    if (mimeType.includes('zip') || mimeType.includes('archive')) return '📦';
    if (mimeType.includes('text')) return '📝';
    return '📎';
  };

  const getStateColor = () => {
    switch (entry.state) {
      case 'completed': return '#34D399';
      case 'failed': case 'cancelled': return '#F87171';
      case 'transferring': return '#818CF8';
      case 'verifying': return '#FBBF24';
      default: return '#8B8F9A';
    }
  };

  const getStateLabel = () => {
    switch (entry.state) {
      case 'offered': return 'Pending';
      case 'accepted': return 'Starting';
      case 'transferring': return `${progress}%`;
      case 'paused': return 'Paused';
      case 'verifying': return 'Verifying';
      case 'completed': return 'Completed';
      case 'cancelled': return 'Cancelled';
      case 'failed': return 'Failed';
    }
  };

  return (
    <div
      className="rounded-xl p-4"
      style={{
        background: isSent ? 'rgba(99, 102, 241, 0.06)' : 'rgba(255, 255, 255, 0.03)',
        border: `1px solid ${isSent ? 'rgba(99, 102, 241, 0.12)' : 'rgba(255, 255, 255, 0.06)'}`,
        marginLeft: isSent ? '48px' : '0',
        marginRight: isSent ? '0' : '48px',
      }}
    >
      <div className="flex items-start gap-3">
        {/* File icon */}
        <div
          className="w-10 h-10 rounded-lg flex items-center justify-center text-lg flex-shrink-0"
          style={{
            background: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255, 255, 255, 0.06)',
          }}
        >
          {getFileIcon(entry.mimeType)}
        </div>

        <div className="flex-1 min-w-0">
          {/* File name & direction */}
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-sm font-medium truncate" style={{ color: '#F1F2F4' }}>
              {entry.fileName}
            </span>
            <span className="text-xs flex-shrink-0" style={{ color: getStateColor() }}>
              {getStateLabel()}
            </span>
          </div>

          {/* File size & speed */}
          <div className="flex items-center gap-3 mb-2">
            <span className="text-xs" style={{ color: '#5C5F6A' }}>
              {formatSize(entry.fileSize)}
            </span>
            {entry.state === 'transferring' && (
              <>
                <span className="text-xs" style={{ color: '#8B8F9A' }}>
                  {formatSpeed(entry.speed)}
                </span>
                <span className="text-xs" style={{ color: '#5C5F6A' }}>
                  ~{formatEta(entry.eta)}
                </span>
              </>
            )}
            <span className="text-xs" style={{ color: isSent ? '#818CF8' : '#8B8F9A' }}>
              {isSent ? '↑ Sent' : '↓ Received'}
            </span>
          </div>

          {/* Progress bar */}
          {(entry.state === 'transferring' || entry.state === 'verifying') && (
            <div className="progress-bar">
              <div
                className={`progress-bar-fill ${entry.state === 'verifying' ? 'animated' : ''}`}
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {entry.state === 'completed' && (
            <div className="progress-bar">
              <div className="progress-bar-fill" style={{ width: '100%', background: '#34D399' }} />
            </div>
          )}

          {/* Download link for received files */}
          {entry.state === 'completed' && entry.direction === 'received' && entry.blobUrl && (
            <a
              href={entry.blobUrl}
              download={entry.fileName}
              className="inline-flex items-center gap-1 text-xs mt-2 font-medium transition-colors hover:opacity-80"
              style={{ color: '#818CF8' }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 4V16M12 16L8 12M12 16L16 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M4 20H20" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
              </svg>
              Save again
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Text Message Card ──────────────────────────────────────────────────────

function TextMessageCard({ entry }: { entry: TextMessageEntry }) {
  const isSent = entry.direction === 'sent';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(entry.text);
    } catch {
      // fallback
    }
  };

  return (
    <div
      className="rounded-xl px-4 py-3 max-w-md cursor-pointer group"
      style={{
        background: isSent ? 'rgba(99, 102, 241, 0.1)' : 'rgba(255, 255, 255, 0.05)',
        border: `1px solid ${isSent ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255, 255, 255, 0.08)'}`,
        marginLeft: isSent ? 'auto' : '0',
        marginRight: isSent ? '0' : 'auto',
      }}
      onClick={handleCopy}
      title="Click to copy"
    >
      <p className="text-sm whitespace-pre-wrap break-words" style={{ color: '#F1F2F4' }}>
        {entry.text}
      </p>
      <div className="flex items-center justify-between mt-1">
        <span className="text-[10px]" style={{ color: '#5C5F6A' }}>
          {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
        <span className="text-[10px] opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: '#8B8F9A' }}>
          Click to copy
        </span>
      </div>
    </div>
  );
}

// ─── Sticker Card ───────────────────────────────────────────────────────────

function StickerCard({ entry }: { entry: StickerEntry }) {
  const isSent = entry.direction === 'sent';

  // Built-in sticker mapping
  const stickerMap: Record<string, string> = {
    'thumbs-up': '👍',
    'heart': '❤️',
    'fire': '🔥',
    'rocket': '🚀',
    'party': '🎉',
    'star': '⭐',
    'laugh': '😂',
    'cool': '😎',
    'wave': '👋',
    'check': '✅',
    'clap': '👏',
    'mind-blown': '🤯',
  };

  return (
    <div
      className="text-5xl py-2"
      style={{
        textAlign: isSent ? 'right' : 'left',
      }}
    >
      {stickerMap[entry.stickerId] ?? entry.stickerId}
    </div>
  );
}

// ─── System Event Card ──────────────────────────────────────────────────────

function SystemEventCard({ entry }: { entry: SystemEventEntry }) {
  return (
    <div className="flex items-center justify-center py-2">
      <div className="flex items-center gap-2 px-4 py-1.5 rounded-full" style={{ background: 'rgba(255, 255, 255, 0.03)' }}>
        <div className="w-1.5 h-1.5 rounded-full" style={{ background: '#5C5F6A' }} />
        <span className="text-xs" style={{ color: '#5C5F6A' }}>
          {entry.event}
          {entry.detail && <span style={{ color: '#8B8F9A' }}> — {entry.detail}</span>}
        </span>
      </div>
    </div>
  );
}
