import React, { useState } from 'react';
import { clsx } from 'clsx';
import { Folder, ChevronDown, ChevronUp, Check } from 'lucide-react';
import { formatBytes } from '../../core/format';
import { middleEllipsis } from '../../ui/file-utils';
import type { FileTransferEntry } from '../../stores/timeline-store';

export interface FolderCardProps {
  folderName: string;
  files: FileTransferEntry[];
  peerName?: string;
}

export const FolderCard: React.FC<FolderCardProps> = ({
  folderName,
  files,
}) => {
  const [expanded, setExpanded] = useState(false);

  const totalBytes = files.reduce((acc, f) => acc + f.fileSize, 0);
  const totalCompleted = files.filter((f) => f.state === 'completed').length;
  const isAllDone = totalCompleted === files.length && files.length > 0;
  const isSender = files[0]?.direction === 'sent';

  const aggregateProgress =
    files.length > 0
      ? files.reduce((acc, f) => acc + (f.progress || 0), 0) / files.length
      : 0;

  return (
    <div className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[var(--r-md)] p-3 space-y-2 select-none box-border transition-colors hover:border-[var(--border-hover)]">
      {/* Top Row: Folder Icon + Summary + Chevron */}
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-[var(--r-sm)] bg-[var(--accent)]/10 text-[var(--accent)] flex items-center justify-center shrink-0">
            <Folder size={16} />
          </div>

          <div className="min-w-0 flex-1">
            <h4
              title={folderName}
              className="text-[13px] sm:text-[14px] font-medium text-[var(--text)] truncate leading-tight"
            >
              {middleEllipsis(folderName, 32)}
            </h4>
            <div className="text-[11px] sm:text-[12px] text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5">
              <span>{files.length} files</span>
              <span>·</span>
              <span>{formatBytes(totalBytes)}</span>
              <span>·</span>
              <span
                className={clsx(
                  isAllDone
                    ? 'text-[var(--success)] font-medium inline-flex items-center gap-1'
                    : 'text-[var(--text-muted)]'
                )}
              >
                {isAllDone && <Check size={12} strokeWidth={2.5} />}
                {isAllDone ? (isSender ? 'Sent' : 'Saved') : `${totalCompleted}/${files.length} items`}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isAllDone && (
            <span className="text-[12px] sm:text-[13px] font-semibold text-[var(--text)] font-mono tabular-nums">
              {Math.round(aggregateProgress * 100)}%
            </span>
          )}
          <button
            type="button"
            aria-label={expanded ? 'Collapse folder files' : 'Expand folder files'}
            onClick={() => setExpanded((prev) => !prev)}
            className="w-7 h-7 rounded-[var(--r-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
          >
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {/* Aggregate Progress Bar (3px) if not done */}
      {!isAllDone && (
        <div className="w-full h-[3px] bg-[var(--surface-2)] rounded-full overflow-hidden shrink-0">
          <div
            className="h-full bg-[var(--accent)] rounded-full transition-all duration-200"
            style={{ width: `${Math.min(100, Math.max(0, aggregateProgress * 100))}%` }}
          />
        </div>
      )}

      {/* Expanded Child List */}
      {expanded && (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--border)] max-h-56 overflow-y-auto space-y-1.5 pr-1">
          {files.map((file) => (
            <div
              key={file.id}
              className="flex items-center justify-between text-[11px] py-1 px-2 rounded-[var(--r-sm)] bg-[var(--surface-2)]/60"
            >
              <span className="truncate max-w-[240px] text-[var(--text)]">
                {file.relativePath || file.fileName}
              </span>
              <div className="flex items-center gap-2 shrink-0 font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                <span>{formatBytes(file.fileSize)}</span>
                {file.state === 'completed' ? (
                  <Check size={11} className="text-[var(--success)]" />
                ) : (
                  <span>{Math.round((file.progress || 0) * 100)}%</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
