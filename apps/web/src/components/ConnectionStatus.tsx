import type { ConnectionType } from '@beamdrop/protocol';

interface ConnectionStatusProps {
  isConnected: boolean;
  connectionType: ConnectionType | null;
  remoteName: string | null;
  webRTCState?: RTCPeerConnectionState | 'new';
}

export function ConnectionStatus({ isConnected, connectionType, remoteName, webRTCState = 'new' }: ConnectionStatusProps) {
  const isConnecting = !isConnected && (webRTCState === 'new' || webRTCState === 'connecting');

  const statusClass = isConnected
    ? connectionType === 'relayed'
      ? 'relayed'
      : 'connected'
    : isConnecting
      ? 'connecting'
      : 'disconnected';

  const statusLabel = isConnected
    ? connectionType === 'relayed'
      ? 'Connected (Relayed)'
      : 'Connected (Direct)'
    : isConnecting
      ? 'Connecting...'
      : 'Disconnected';

  return (
    <div className="flex items-center gap-3">
      <div className={`status-dot ${statusClass}`} />
      <div>
        <div className="flex items-center gap-2">
          {remoteName && (
            <span className="text-sm font-medium" style={{ color: '#F1F2F4' }}>
              {remoteName}
            </span>
          )}
          <span className="text-xs" style={{ color: isConnected ? '#34D399' : isConnecting ? '#FBBF24' : '#F87171' }}>
            {statusLabel}
          </span>
        </div>
        {isConnected && connectionType === 'relayed' && (
          <span className="text-[10px]" style={{ color: '#5C5F6A' }}>
            Traffic relayed through server
          </span>
        )}
      </div>
    </div>
  );
}
