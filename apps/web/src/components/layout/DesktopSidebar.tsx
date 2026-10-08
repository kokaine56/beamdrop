import React, { useRef } from 'react';
import {
  Wifi,
  Radio,
  LogOut,
  FileText,
  Folder,
  Zap,
} from 'lucide-react';
import { Card, Button, DeviceIcon } from '../../ui';
import { useAppStore } from '../../stores/app-store';
import { useTimelineStore, type FileTransferEntry } from '../../stores/timeline-store';
import { sessionOrchestrator } from '../../core/session';
import { transferEngine } from '../../core/transfer';
import { formatSpeed } from '../../core/format';
import { useToast } from '../../ui/Toast';

export const DesktopSidebar: React.FC = () => {
  const store = useAppStore();
  const timeline = useTimelineStore();
  const { toast } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const peerName = store.remoteDevice?.name || 'Device';
  const isRelayed = store.connectionType === 'relayed';
  const isDirect = store.isConnected && !isRelayed;

  // Active transfers count and aggregate speed
  const activeTransfers = timeline.entries.filter(
    (e): e is FileTransferEntry =>
      e.type === 'file_transfer' &&
      ['offered', 'accepted', 'transferring', 'paused', 'verifying'].includes(
        (e as FileTransferEntry).state
      )
  );

  const totalSpeed = activeTransfers.reduce((acc, t) => acc + (t.speed || 0), 0);

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      toast({
        message: `Sending ${e.target.files.length} file${e.target.files.length > 1 ? 's' : ''}`,
        type: 'info',
      });
      await transferEngine.sendFiles(e.target.files);
    }
  };

  const handleSelectFolder = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      toast({
        message: `Sending folder with ${e.target.files.length} files`,
        type: 'info',
      });
      await transferEngine.sendFolder(Array.from(e.target.files));
    }
  };

  const handleEndSession = () => {
    sessionOrchestrator.disconnect();
    toast({ message: 'Session ended', type: 'info' });
  };

  return (
    <aside className="w-[300px] shrink-0 border-r border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col justify-between space-y-6 select-none overflow-y-auto">
      {/* Hidden file pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleSelectFiles}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        // @ts-ignore
        webkitdirectory="true"
        onChange={handleSelectFolder}
        className="hidden"
      />

      <div className="space-y-5">
        {/* Group 1: Session Card */}
        <div className="space-y-3">
          <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            Active Peer
          </span>
          <Card padding="sm" className="bg-[var(--surface-2)] space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--surface)] border border-[var(--border)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <DeviceIcon name={peerName} size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[14px] font-semibold text-[var(--text)] truncate">
                  {peerName}
                </h3>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
                      isDirect
                        ? 'bg-[var(--success)]/15 text-[var(--success)]'
                        : 'bg-[var(--warning)]/15 text-[var(--warning)]'
                    }`}
                  >
                    {isDirect ? <Wifi size={11} /> : <Radio size={11} />}
                    {isDirect ? 'Direct LAN' : 'Relayed'}
                  </span>
                </div>
              </div>
            </div>

            <Button
              variant="ghost"
              size="sm"
              fullWidth
              icon={<LogOut size={13} />}
              onClick={handleEndSession}
              className="text-[var(--danger)] hover:bg-[var(--danger)]/10"
            >
              End session
            </Button>
          </Card>
        </div>

        {/* Group 2: Send Actions */}
        <div className="space-y-3">
          <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            Quick Send
          </span>
          <div className="space-y-2">
            <Button
              variant="secondary"
              size="md"
              fullWidth
              icon={<FileText size={15} />}
              onClick={() => fileInputRef.current?.click()}
            >
              Select Files
            </Button>
            <Button
              variant="secondary"
              size="md"
              fullWidth
              icon={<Folder size={15} />}
              onClick={() => folderInputRef.current?.click()}
            >
              Select Folder
            </Button>
          </div>
          <p className="text-[12px] text-[var(--text-muted)] text-center pt-1">
            or drop files anywhere in window
          </p>
        </div>

        {/* Group 3: Active Transfer Summary (Only when transferring) */}
        {activeTransfers.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-[var(--border)]">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[var(--text-muted)] flex items-center gap-1.5">
                <Zap size={13} className="text-[var(--accent)]" /> Active transfers
              </span>
              <span className="font-semibold text-[var(--text)]">
                {activeTransfers.length}
              </span>
            </div>
            <div className="flex items-center justify-between text-[12px] font-mono tabular-nums">
              <span className="text-[var(--text-muted)]">Speed</span>
              <span className="font-medium text-[var(--success)]">
                {formatSpeed(totalSpeed)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Footer Info */}
      <div className="pt-4 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)] space-y-1">
        <p>End-to-end encrypted link</p>
        <p className="opacity-80">Local WebRTC data channel</p>
      </div>
    </aside>
  );
};
