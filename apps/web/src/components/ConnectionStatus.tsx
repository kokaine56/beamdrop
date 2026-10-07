import { useState, useEffect } from 'react';
import type { ConnectionType, SessionState } from '@beamdrop/protocol';
import { diagnostics } from '../core/diagnostics';

interface ConnectionStatusProps {
  isConnected: boolean;
  connectionType: ConnectionType | null;
  remoteName: string | null;
  webRTCState?: RTCPeerConnectionState | 'new';
  sessionState?: SessionState;
  error?: string | null;
  isLoading?: boolean;
}

export function ConnectionStatus({ 
  isConnected, 
  connectionType, 
  remoteName, 
  webRTCState = 'new',
  sessionState = 'created',
  error,
  isLoading
}: ConnectionStatusProps) {
  const [wakingUp, setWakingUp] = useState(false);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    if (isLoading || sessionState === 'created') {
      timeout = setTimeout(() => {
        setWakingUp(true);
      }, 3000);
    } else {
      setWakingUp(false);
    }
    return () => clearTimeout(timeout);
  }, [isLoading, sessionState]);

  let statusClass = 'disconnected';
  let statusLabel = 'Disconnected';
  let statusColor = '#F87171'; // Red
  let subLabel = '';

  if (error) {
    statusClass = 'disconnected';
    statusLabel = 'Failed';
    statusColor = '#F87171';
    
    // Find the latest stage in diagnostics to provide more context
    const stages = diagnostics.getStages();
    let lastStage = 'Unknown stage';
    if (stages['S8_DataChannel']?.ctlError) lastStage = 'Data Channel Error';
    else if (stages['S7_ICE']?.error) lastStage = 'ICE Negotiation Failed';
    else if (stages['S6_SignalExchange']?.decryptionFailures) lastStage = 'Decryption Failed';
    else if (stages['S4_SignalingWS']?.event === 'close') lastStage = 'Signaling Disconnected';
    
    subLabel = `${lastStage} - ${error}`;
  } else if (isConnected) {
    statusClass = connectionType === 'relayed' ? 'relayed' : 'connected';
    statusLabel = connectionType === 'relayed' ? 'Connected (Relayed)' : 'Connected (Direct)';
    statusColor = '#34D399'; // Green
    if (connectionType === 'relayed') {
      subLabel = 'Traffic relayed through server';
    }
  } else if (isLoading || sessionState === 'created') {
    statusClass = 'connecting';
    statusLabel = wakingUp ? 'Server is waking up...' : 'Reaching server...';
    statusColor = '#FBBF24'; // Yellow
  } else if (sessionState === 'claimed') {
    statusClass = 'connecting';
    statusLabel = 'Waiting for host approval...';
    statusColor = '#FBBF24';
  } else if (sessionState === 'approved' || webRTCState === 'connecting' || webRTCState === 'new') {
    statusClass = 'connecting';
    statusLabel = 'Connecting...';
    statusColor = '#FBBF24';
  } else if (sessionState === 'denied') {
    statusClass = 'disconnected';
    statusLabel = 'Connection denied';
    statusColor = '#F87171';
  } else if (sessionState === 'expired') {
    statusClass = 'disconnected';
    statusLabel = 'Session expired';
    statusColor = '#F87171';
  } else if (sessionState === 'disconnected') {
    statusClass = 'disconnected';
    statusLabel = 'Disconnected';
    statusColor = '#F87171';
  }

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
          <span className="text-xs" style={{ color: statusColor }}>
            {statusLabel}
          </span>
        </div>
        {subLabel && (
          <span className="text-[10px]" style={{ color: error ? '#FCA5A5' : '#5C5F6A' }}>
            {subLabel}
          </span>
        )}
      </div>
    </div>
  );
}
