import React from 'react';
import { clsx } from 'clsx';
import { DeviceIcon } from '../../ui';
import { useAppStore } from '../../stores/app-store';

export interface PeerStatusCardProps {
  className?: string;
}

export const PeerStatusCard: React.FC<PeerStatusCardProps> = ({ className = '' }) => {
  const store = useAppStore();

  const peerName = store.remoteDevice?.name || 'Device';
  const isRelayed = store.connectionType === 'relayed';
  const isInterrupted = store.webRTCState === 'disconnected';
  const isDirect = store.isConnected && !isRelayed;

  if (!store.isConnected) return null;

  return (
    <div
      className={clsx(
        'w-full bg-[var(--surface)] border border-[var(--border)] rounded-[var(--r-md)] px-4 py-2.5 flex items-center justify-between gap-3 shadow-xs select-none min-h-[56px] max-h-[64px] box-border',
        className
      )}
    >
      {/* Device Icon + Peer Name & Single Status */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="w-9 h-9 rounded-[var(--r-sm)] bg-[var(--surface-2)] border border-[var(--border)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <DeviceIcon name={peerName} size={18} />
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold text-[var(--text)] truncate leading-tight">
            {peerName}
          </h2>

          <div className="flex items-center gap-1.5 mt-1 text-[12px] text-[var(--text-muted)] leading-none">
            <span
              className={clsx(
                'w-2 h-2 rounded-full shrink-0',
                isInterrupted
                  ? 'bg-[var(--warning)] animate-pulse'
                  : isDirect
                  ? 'bg-[var(--success)]'
                  : 'bg-[var(--warning)]'
              )}
            />
            <span className="truncate">
              {isInterrupted ? 'Connection interrupted · Reconnecting…' : isDirect ? 'Direct LAN' : 'Relayed TURN'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
