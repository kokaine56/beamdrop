import React, { useState, useEffect } from 'react';
import { clsx } from 'clsx';
import {
  FileText,
  Image as ImageIcon,
  Video as VideoIcon,
  Music,
  Archive,
  Code,
  File,
  Check,
  X,
  RotateCcw,
  Download,
  Eye,
  MoreVertical,
  ShieldAlert,
  Copy,
  Trash2,
} from 'lucide-react';
import { Button, IconButton, Progress, Menu } from '../../ui';
import { formatBytes, formatSpeed, formatEta } from '../../core/format';
import { middleEllipsis, getFileCategory, isDangerousExtension } from '../../ui/file-utils';
import type { FileTransferEntry } from '../../stores/timeline-store';
import { transferEngine } from '../../core/transfer';
import { useToast } from '../../ui/Toast';

export interface FileCardProps {
  entry: FileTransferEntry;
  peerName?: string;
  onPreview?: (entry: FileTransferEntry) => void;
  onRemove?: (id: string) => void;
}

const FileCardInner: React.FC<FileCardProps> = ({
  entry,
  peerName = 'peer',
  onPreview,
  onRemove,
}) => {
  const { toast } = useToast();
  const [justCompleted, setJustCompleted] = useState(false);

  const isSender = entry.direction === 'sent';
  const isActive = ['offered', 'accepted', 'transferring', 'paused', 'verifying'].includes(
    entry.state
  );
  const isDone = entry.state === 'completed';
  const isFailed = entry.state === 'failed';
  const isCancelled = entry.state === 'cancelled';

  // Trigger 600ms green success flash upon transfer completion
  useEffect(() => {
    if (entry.state === 'completed') {
      setJustCompleted(true);
      const timer = setTimeout(() => setJustCompleted(false), 600);
      return () => clearTimeout(timer);
    }
  }, [entry.state]);

  const category = getFileCategory(entry.fileName, entry.mimeType);
  const isDangerous = isDangerousExtension(entry.fileName);

  // Status text formulation
  const getStatusText = () => {
    const dirArrow = isSender ? '↑' : '↓';

    switch (entry.state) {
      case 'offered':
        return isSender ? `${dirArrow} Waiting for ${peerName} to accept` : `${dirArrow} Waiting in queue`;
      case 'accepted':
      case 'transferring':
        return isSender ? `${dirArrow} Sending…` : `${dirArrow} Receiving…`;
      case 'paused':
        return `${dirArrow} Paused`;
      case 'verifying':
        return `${dirArrow} Checking integrity…`;
      case 'completed':
        return isSender ? `${dirArrow} Sent` : `${dirArrow} Saved`;
      case 'failed':
        return 'Failed';
      case 'cancelled':
        return 'Cancelled';
      default:
        return entry.state;
    }
  };

  const handleSave = () => {
    if (entry.blobUrl) {
      const a = document.createElement('a');
      a.href = entry.blobUrl;
      a.download = entry.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast({ message: `Saved ${entry.fileName}`, type: 'success' });
    }
  };

  const handleCopyName = async () => {
    try {
      await navigator.clipboard.writeText(entry.fileName);
      toast({ message: 'File name copied', type: 'info' });
    } catch {
      // ignore
    }
  };

  const handleCancel = () => {
    transferEngine.cancelTransfer(entry.transferId);
    toast({ message: 'Transfer cancelled', type: 'info' });
  };

  const handleRetry = () => {
    toast({ message: 'Please re-select the file to retry send', type: 'info' });
  };

  // Thumbnail / category icon rendering
  const renderThumbnail = () => {
    if (entry.blobUrl && (category === 'image' || category === 'video')) {
      if (category === 'image') {
        return (
          <img
            src={entry.blobUrl}
            alt={entry.fileName}
            onClick={() => onPreview?.(entry)}
            className="w-12 h-12 rounded-[10px] object-cover cursor-pointer hover:opacity-90 transition-opacity border border-[var(--border)] shrink-0"
          />
        );
      }
    }

    const iconMap = {
      image: <ImageIcon size={22} className="text-purple-400" />,
      video: <VideoIcon size={22} className="text-pink-400" />,
      audio: <Music size={22} className="text-amber-400" />,
      document: <FileText size={22} className="text-blue-400" />,
      archive: <Archive size={22} className="text-orange-400" />,
      code: <Code size={22} className="text-emerald-400" />,
      other: <File size={22} className="text-[var(--text-muted)]" />,
    };

    return (
      <div
        onClick={() => entry.blobUrl && onPreview?.(entry)}
        className={clsx(
          'w-12 h-12 rounded-[10px] bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center shrink-0 select-none',
          entry.blobUrl && 'cursor-pointer hover:border-[var(--border-hover)]'
        )}
      >
        {iconMap[category as keyof typeof iconMap]}
      </div>
    );
  };

  const menuItems: any[] = [
    {
      id: 'copy-name',
      label: 'Copy file name',
      icon: <Copy size={14} />,
      onClick: handleCopyName,
    },
  ];

  if (entry.blobUrl) {
    menuItems.unshift({
      id: 'save',
      label: 'Save file',
      icon: <Download size={14} />,
      onClick: handleSave,
    });
    if (category === 'image' || category === 'video' || category === 'audio') {
      menuItems.unshift({
        id: 'preview',
        label: 'Preview',
        icon: <Eye size={14} />,
        onClick: () => onPreview?.(entry),
      });
    }
  }

  if (onRemove) {
    menuItems.push('divider', {
      id: 'remove',
      label: 'Remove from list',
      destructive: true,
      icon: <Trash2 size={14} />,
      onClick: () => onRemove(entry.id),
    });
  }

  return (
    <div
      className={clsx(
        'w-full max-w-[560px] min-h-[72px] bg-[var(--surface)] border rounded-[var(--r-md)] p-3.5 transition-all duration-200 space-y-2.5 shadow-xs select-none',
        justCompleted
          ? 'border-[var(--success)] ring-1 ring-[var(--success)]/40'
          : isFailed
          ? 'border-[var(--danger)]/30 bg-[var(--danger)]/5'
          : 'border-[var(--border)] hover:border-[var(--border-hover)]'
      )}
    >
      {/* Top Row: Thumbnail + Info + Actions */}
      <div className="flex items-start gap-3 min-w-0">
        {renderThumbnail()}

        <div className="flex-1 min-w-0 pr-1">
          {/* Line 1: Name with middle ellipsis */}
          <div className="flex items-center justify-between gap-2">
            <h4
              title={entry.fileName}
              className="text-[14px] sm:text-[15px] font-medium text-[var(--text)] truncate leading-tight"
            >
              {middleEllipsis(entry.fileName, 32)}
            </h4>
          </div>

          {/* Line 2: Size & Status */}
          <div className="flex items-center justify-between gap-2 mt-1">
            <div className="text-[12px] sm:text-[13px] text-[var(--text-muted)] flex items-center gap-1.5 truncate">
              <span>{formatBytes(entry.fileSize)}</span>
              <span>·</span>
              <span
                className={clsx(
                  isDone && 'text-[var(--success)] font-medium flex items-center gap-1',
                  isFailed && 'text-[var(--danger)] font-medium',
                  isCancelled && 'text-[var(--text-muted)]'
                )}
              >
                {isDone && <Check size={12} strokeWidth={2.5} />}
                {getStatusText()}
              </span>
            </div>

            {/* Quick Action Button on Line 2 (Save / Preview / Retry) */}
            <div className="shrink-0 flex items-center gap-1">
              {!isSender && isDone && entry.blobUrl && (
                <Button variant="secondary" size="sm" icon={<Download size={13} />} onClick={handleSave}>
                  Save
                </Button>
              )}
              {isFailed && (
                <Button variant="danger" size="sm" icon={<RotateCcw size={13} />} onClick={handleRetry}>
                  Retry
                </Button>
              )}
              {isActive && (
                <IconButton variant="ghost" size="sm" aria-label="Cancel transfer" onClick={handleCancel}>
                  <X size={15} />
                </IconButton>
              )}
              <Menu
                align="right"
                trigger={
                  <IconButton variant="ghost" size="sm" aria-label="File options">
                    <MoreVertical size={15} />
                  </IconButton>
                }
                items={menuItems}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Progress Row: Only Active while transferring */}
      {isActive && (
        <div className="space-y-1.5 pt-1">
          <Progress
            value={entry.progress * 100}
            variant="accent"
            size="md"
          />
          <div className="flex justify-between items-center text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
            <span className="font-semibold text-[var(--text)]">
              {Math.round(entry.progress * 100)}%
            </span>
            <span className="flex items-center gap-2">
              <span>{formatSpeed(entry.speed)}</span>
              {entry.eta > 0 && <span>· {formatEta(entry.eta)}</span>}
            </span>
          </div>
        </div>
      )}

      {/* Dangerous Extension Warning Notice */}
      {isDangerous && !isSender && (
        <div className="mt-2 p-2 rounded-[var(--r-sm)] bg-[var(--warning)]/10 border border-[var(--warning)]/20 text-[11px] text-[var(--warning)] flex items-center gap-2 leading-tight">
          <ShieldAlert size={14} className="shrink-0" />
          <span>Only open executable files from people you trust.</span>
        </div>
      )}
    </div>
  );
};

// Memoized: the timeline re-renders on every progress tick of every active
// transfer; without this, all N cards re-render per update (O(N²) total).
export const FileCard = React.memo(FileCardInner);
