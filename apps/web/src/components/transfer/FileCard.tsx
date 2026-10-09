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
  AlertCircle,
} from 'lucide-react';
import { Menu } from '../../ui';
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
  const [showErrorDetails, setShowErrorDetails] = useState(false);

  const isSender = entry.direction === 'sent';
  const isActive = ['offered', 'accepted', 'transferring', 'paused', 'verifying'].includes(
    entry.state
  );
  const isFailed = entry.state === 'failed';
  const isCancelled = entry.state === 'cancelled';

  // Brief subtle border pulse upon completion
  useEffect(() => {
    if (entry.state === 'completed') {
      setJustCompleted(true);
      const timer = setTimeout(() => setJustCompleted(false), 800);
      return () => clearTimeout(timer);
    }
  }, [entry.state]);

  const category = getFileCategory(entry.fileName, entry.mimeType);
  const isDangerous = isDangerousExtension(entry.fileName);

  // Status text formulation
  const getStatusText = () => {
    switch (entry.state) {
      case 'offered':
        return isSender ? `Waiting for ${peerName}` : 'Incoming…';
      case 'accepted':
      case 'transferring':
        return isSender ? 'Sending' : 'Receiving';
      case 'paused':
        return 'Paused';
      case 'verifying':
        return 'Verifying…';
      case 'completed':
        return isSender ? 'Sent' : 'Saved';
      case 'failed':
        return 'Failed';
      case 'cancelled':
        return 'Cancelled';
      default:
        return entry.state;
    }
  };

  // Structured concise error summaries
  const getErrorSummary = () => {
    if (!entry.error) return null;
    const lower = entry.error.toLowerCase();

    if (
      lower.includes('connection lost') ||
      lower.includes('connection failed') ||
      lower.includes('peer disconnected')
    ) {
      return {
        short: 'Connection lost',
        why: 'The peer-to-peer connection was interrupted or closed.',
        fix: 'Ensure both devices are on the same Wi-Fi network and re-select the file to retry.',
      };
    }
    if (lower.includes('https') || lower.includes('secure context')) {
      return {
        short: 'HTTPS required for large files',
        why: 'Browser restricts OPFS disk streaming to Secure Contexts (HTTPS). Files > 256 MB cannot stream over plain HTTP.',
        fix: 'Access BeamDrop using the HTTPS LAN address displayed on your PC, or install the Root CA certificate.',
      };
    }
    if (lower.includes('quota') || lower.includes('quotaexceedederror')) {
      return {
        short: 'Storage quota exceeded',
        why: 'Device browser storage is full or lacks free space for this file.',
        fix: 'Free up internal storage space on your device and retry the transfer.',
      };
    }
    if (lower.includes('cancel')) {
      return {
        short: 'Cancelled by peer',
        why: 'The transfer was cancelled before completion.',
        fix: null,
      };
    }
    return {
      short: entry.error.length > 36 ? `${entry.error.slice(0, 36)}…` : entry.error,
      why: entry.error,
      fix: null,
    };
  };

  const errorInfo = getErrorSummary();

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
    toast({ message: 'Please re-select the file to retry transfer', type: 'info' });
  };

  // Thumbnail / Category Icon
  const renderThumbnail = () => {
    if (entry.blobUrl && (category === 'image' || category === 'video')) {
      if (category === 'image') {
        return (
          <img
            src={entry.blobUrl}
            alt={entry.fileName}
            onClick={() => onPreview?.(entry)}
            className="w-8 h-8 rounded-[var(--r-sm)] object-cover cursor-pointer hover:opacity-90 transition-opacity border border-[var(--border)] shrink-0"
          />
        );
      }
    }

    const iconMap = {
      image: <ImageIcon size={16} className="text-purple-400" />,
      video: <VideoIcon size={16} className="text-pink-400" />,
      audio: <Music size={16} className="text-amber-400" />,
      document: <FileText size={16} className="text-blue-400" />,
      archive: <Archive size={16} className="text-orange-400" />,
      code: <Code size={16} className="text-emerald-400" />,
      other: <File size={16} className="text-[var(--text-muted)]" />,
    };

    return (
      <div
        onClick={() => entry.blobUrl && onPreview?.(entry)}
        className={clsx(
          'w-8 h-8 rounded-[var(--r-sm)] bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center shrink-0 select-none',
          entry.blobUrl && 'cursor-pointer hover:border-[var(--border-hover)]'
        )}
      >
        {iconMap[category as keyof typeof iconMap]}
      </div>
    );
  };

  // Secondary actions menu
  const menuItems: any[] = [
    {
      id: 'copy-name',
      label: 'Copy file name',
      icon: <Copy size={14} />,
      onClick: handleCopyName,
    },
  ];

  if (isActive) {
    menuItems.unshift({
      id: 'cancel',
      label: 'Cancel transfer',
      destructive: true,
      icon: <X size={14} />,
      onClick: handleCancel,
    });
  }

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

  if (errorInfo) {
    menuItems.push({
      id: 'details',
      label: showErrorDetails ? 'Hide details' : 'View error details',
      icon: <AlertCircle size={14} />,
      onClick: () => setShowErrorDetails((v) => !v),
    });
  }

  if (onRemove) {
    menuItems.push('divider', {
      id: 'remove',
      label: 'Remove from history',
      destructive: true,
      icon: <Trash2 size={14} />,
      onClick: () => onRemove(entry.id),
    });
  }

  const transferredBytes = Math.round(entry.fileSize * entry.progress);

  // =========================================================================
  // 1. ACTIVE TRANSFER ROW
  // =========================================================================
  if (isActive) {
    return (
      <div className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[var(--r-md)] p-3 space-y-2 select-none box-border transition-colors hover:border-[var(--border-hover)]">
        <div className="flex items-start justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {renderThumbnail()}
            <div className="min-w-0 flex-1">
              <h4
                title={entry.fileName}
                className="text-[13px] sm:text-[14px] font-medium text-[var(--text)] truncate leading-tight"
              >
                {middleEllipsis(entry.fileName, 32)}
              </h4>
              <div className="text-[11px] sm:text-[12px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                {formatBytes(transferredBytes)} / {formatBytes(entry.fileSize)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[12px] sm:text-[13px] font-semibold text-[var(--text)] font-mono tabular-nums">
              {Math.round(entry.progress * 100)}%
            </span>
            <Menu
              align="right"
              trigger={
                <button
                  type="button"
                  aria-label="Transfer options"
                  className="w-7 h-7 rounded-[var(--r-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
                >
                  <MoreVertical size={14} />
                </button>
              }
              items={menuItems}
            />
          </div>
        </div>

        {/* Speed, ETA & Status */}
        <div className="flex items-center justify-between text-[11px] sm:text-[12px] text-[var(--text-muted)] leading-none pt-0.5">
          <span className="truncate">
            {getStatusText()}
            {entry.speed > 0 ? ` · ${formatSpeed(entry.speed)}` : ''}
            {entry.eta > 0 ? ` · ~${formatEta(entry.eta)} remaining` : ''}
          </span>
        </div>

        {/* Thin, elegant 3px progress bar */}
        <div className="w-full h-[3px] bg-[var(--surface-2)] rounded-full overflow-hidden shrink-0">
          <div
            className="h-full bg-[var(--accent)] rounded-full transition-all duration-200"
            style={{ width: `${Math.min(100, Math.max(0, entry.progress * 100))}%` }}
          />
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. FAILED TRANSFER ROW
  // =========================================================================
  if (isFailed) {
    return (
      <div className="w-full bg-[var(--surface)] border border-[var(--danger)]/25 rounded-[var(--r-md)] p-3 select-none box-border space-y-1.5 transition-colors">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--danger)]/10 text-[var(--danger)] flex items-center justify-center shrink-0 font-bold text-[13px]">
              !
            </div>
            <div className="min-w-0 flex-1">
              <h4
                title={entry.fileName}
                className="text-[13px] sm:text-[14px] font-medium text-[var(--text)] truncate leading-tight"
              >
                {middleEllipsis(entry.fileName, 32)}
              </h4>
              <div className="text-[11px] sm:text-[12px] text-[var(--danger)] flex items-center gap-1.5 mt-0.5">
                <span>{formatBytes(entry.fileSize)}</span>
                <span>·</span>
                <span className="font-medium">Failed</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRetry}
              className="h-7 px-2.5 rounded-[var(--r-sm)] bg-[var(--danger)]/15 hover:bg-[var(--danger)]/25 text-[var(--danger)] text-[11px] font-medium inline-flex items-center gap-1 transition-colors border border-[var(--danger)]/30 cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>Retry</span>
            </button>
            <Menu
              align="right"
              trigger={
                <button
                  type="button"
                  aria-label="Failed transfer options"
                  className="w-7 h-7 rounded-[var(--r-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
                >
                  <MoreVertical size={14} />
                </button>
              }
              items={menuItems}
            />
          </div>
        </div>

        {errorInfo && (
          <div className="text-[11px] text-[var(--text-muted)] pl-9.5 flex items-center justify-between gap-2">
            <span className="truncate">{errorInfo.short}</span>
            <button
              type="button"
              onClick={() => setShowErrorDetails((v) => !v)}
              className="text-[10px] text-[var(--accent)] hover:underline shrink-0 cursor-pointer"
            >
              {showErrorDetails ? 'Hide details' : 'Details'}
            </button>
          </div>
        )}

        {showErrorDetails && errorInfo && (
          <div className="mt-1.5 ml-9.5 p-2 rounded-[var(--r-sm)] bg-[var(--surface-2)] border border-[var(--border)] text-[11px] space-y-1">
            <p className="text-[var(--text-muted)] leading-relaxed">
              <strong className="text-[var(--text)] font-medium">Why: </strong>
              {errorInfo.why}
            </p>
            {errorInfo.fix && (
              <p className="text-[var(--accent)] leading-relaxed">
                <strong className="text-[var(--text)] font-medium">Fix: </strong>
                {errorInfo.fix}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 3. CANCELLED TRANSFER ROW
  // =========================================================================
  if (isCancelled) {
    return (
      <div className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[var(--r-md)] p-3 select-none box-border transition-colors hover:border-[var(--border-hover)]">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--surface-2)] text-[var(--text-muted)] flex items-center justify-center shrink-0">
              <X size={13} />
            </div>
            <div className="min-w-0 flex-1">
              <h4
                title={entry.fileName}
                className="text-[13px] sm:text-[14px] font-medium text-[var(--text-muted)] truncate leading-tight"
              >
                {middleEllipsis(entry.fileName, 32)}
              </h4>
              <div className="text-[11px] sm:text-[12px] text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5">
                <span>{formatBytes(entry.fileSize)}</span>
                <span>·</span>
                <span>Cancelled</span>
              </div>
            </div>
          </div>

          <Menu
            align="right"
            trigger={
              <button
                type="button"
                aria-label="Cancelled transfer options"
                className="w-7 h-7 rounded-[var(--r-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
              >
                <MoreVertical size={14} />
              </button>
            }
            items={menuItems}
          />
        </div>
      </div>
    );
  }

  // =========================================================================
  // 4. COMPLETED TRANSFER ROW
  // =========================================================================
  return (
    <div
      className={clsx(
        'w-full bg-[var(--surface)] border rounded-[var(--r-md)] p-3 select-none box-border transition-colors hover:border-[var(--border-hover)]',
        justCompleted ? 'border-[var(--success)]/60' : 'border-[var(--border)]'
      )}
    >
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--success)]/10 text-[var(--success)] flex items-center justify-center shrink-0">
            <Check size={14} strokeWidth={2.5} />
          </div>

          <div className="min-w-0 flex-1">
            <h4
              title={entry.fileName}
              className="text-[13px] sm:text-[14px] font-medium text-[var(--text)] truncate leading-tight"
            >
              {middleEllipsis(entry.fileName, 32)}
            </h4>
            <div className="text-[11px] sm:text-[12px] text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5">
              <span>{formatBytes(entry.fileSize)}</span>
              <span>·</span>
              <span className="text-[var(--success)] font-medium">Completed</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isSender && entry.blobUrl && (
            <button
              type="button"
              onClick={handleSave}
              className="h-7 px-2.5 rounded-[var(--r-sm)] bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text)] text-[11px] font-medium inline-flex items-center gap-1 transition-colors border border-[var(--border)] cursor-pointer"
            >
              <Download size={12} />
              <span>Save</span>
            </button>
          )}
          <Menu
            align="right"
            trigger={
              <button
                type="button"
                aria-label="File options"
                className="w-7 h-7 rounded-[var(--r-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
              >
                <MoreVertical size={14} />
              </button>
            }
            items={menuItems}
          />
        </div>
      </div>

      {isDangerous && !isSender && (
        <div className="mt-2 p-1.5 rounded-[var(--r-sm)] bg-[var(--warning)]/10 border border-[var(--warning)]/20 text-[10px] text-[var(--warning)] flex items-center gap-1.5 leading-tight">
          <ShieldAlert size={12} className="shrink-0" />
          <span>Only open executable files from people you trust.</span>
        </div>
      )}
    </div>
  );
};

// Memoized: progress updates only re-render the active card
export const FileCard = React.memo(FileCardInner);
