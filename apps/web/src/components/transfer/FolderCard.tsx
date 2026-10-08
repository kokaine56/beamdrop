import React, { useState } from 'react';
import { clsx } from 'clsx';
import { Folder, ChevronDown, ChevronUp, Check } from 'lucide-react';
import { IconButton, Progress } from '../../ui';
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
    <div className="w-full max-w-[560px] bg-[var(--surface)] border border-[var(--border)] rounded-[var(--r-md)] p-3.5 space-y-2.5 shadow-xs select-none">
      {/* Top Row: Folder Icon + Summary + Chevron */}
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-12 h-12 rounded-[10px] bg-[var(--accent)]/10 border border-[var(--accent)]/20 text-[var(--accent)] flex items-center justify-center shrink-0">
          <Folder size={24} />
        </div>

        <div className="flex-1 min-w-0 pr-1">
          <div className="flex items-center justify-between gap-2">
            <h4
              title={folderName}
              className="text-[14px] sm:text-[15px] font-medium text-[var(--text)] truncate leading-tight"
            >
              {middleEllipsis(folderName, 32)}
            </h4>
            <IconButton
              variant="ghost"
              size="sm"
              aria-label={expanded ? 'Collapse folder files' : 'Expand folder files'}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </IconButton>
          </div>

          <div className="flex items-center justify-between gap-2 mt-1">
            <div className="text-[12px] sm:text-[13px] text-[var(--text-muted)] flex items-center gap-1.5 truncate">
              <span>{files.length} files</span>
              <span>·</span>
              <span>{formatBytes(totalBytes)}</span>
              <span>·</span>
              <span className={clsx(isAllDone && 'text-[var(--success)] font-medium flex items-center gap-1')}>
                {isAllDone && <Check size={12} strokeWidth={2.5} />}
                {isAllDone ? (isSender ? 'Sent' : 'Saved') : `${totalCompleted}/${files.length} items`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Aggregate Progress if not done */}
      {!isAllDone && (
        <div className="space-y-1.5 pt-1">
          <Progress value={aggregateProgress * 100} variant="accent" size="md" />
          <div className="flex justify-between items-center text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
            <span>{Math.round(aggregateProgress * 100)}%</span>
            <span>{files.length - totalCompleted} remaining</span>
          </div>
        </div>
      )}

      {/* Expanded Child List */}
      {expanded && (
        <div className="mt-3 pt-3 border-t border-[var(--border)] max-h-56 overflow-y-auto space-y-1.5 pr-1">
          {files.map((file) => (
            <div
              key={file.id}
              className="flex items-center justify-between text-[12px] py-1 px-2 rounded-[var(--r-sm)] bg-[var(--surface-2)]/60"
            >
              <span className="truncate max-w-[240px] text-[var(--text)]">
                {file.relativePath || file.fileName}
              </span>
              <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                <span>{formatBytes(file.fileSize)}</span>
                {file.state === 'completed' ? (
                  <Check size={12} className="text-[var(--success)]" />
                ) : (
                  <span>{Math.round(file.progress * 100)}%</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
