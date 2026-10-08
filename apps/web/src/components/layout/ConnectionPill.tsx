import React, { useState } from 'react';
import { Pill, Popover, Button } from '../../ui';
import { useAppStore } from '../../stores/app-store';
import { sessionOrchestrator } from '../../core/session';
import { generateDiagnosticsText } from '../../ui/diagnostics-helper';
import { useToast } from '../../ui/Toast';
import { Wifi, Radio, Copy, LogOut, Laptop, AlertCircle } from 'lucide-react';

export const ConnectionPill: React.FC = () => {
  const store = useAppStore();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const isRelayed = store.connectionType === 'relayed';
  const isDirect = store.isConnected && !isRelayed;
  const peerName = store.remoteDevice?.name || 'Device';

  // State derivation based on Section 6 specification
  let pillState: {
    variant: 'muted' | 'warning' | 'success' | 'danger';
    text: string;
    spinner?: boolean;
    pulse?: boolean;
    dot?: boolean;
  };

  if (store.error || store.webRTCState === 'failed' || store.sessionState === 'denied') {
    pillState = {
      variant: 'danger',
      text: 'Disconnected',
      dot: true,
    };
  } else if (store.sessionState === 'expired') {
    pillState = {
      variant: 'danger',
      text: 'Session ended',
      dot: true,
    };
  } else if (store.webRTCState === 'disconnected') {
    pillState = {
      variant: 'warning',
      text: 'Reconnecting…',
      spinner: true,
    };
  } else if (store.isConnected) {
    pillState = {
      variant: isDirect ? 'success' : 'warning',
      text: `${isDirect ? 'Direct' : 'Relayed'} · ${peerName}`,
      dot: true,
    };
  } else if (store.webRTCState === 'connecting' || store.sessionState === 'approved') {
    pillState = {
      variant: 'warning',
      text: 'Connecting…',
      spinner: true,
    };
  } else if (store.sessionState === 'claimed') {
    pillState = {
      variant: 'warning',
      text: 'Waiting for approval',
      pulse: true,
    };
  } else if (store.isLoading) {
    pillState = {
      variant: 'muted',
      text: 'Starting…',
      spinner: true,
    };
  } else {
    pillState = {
      variant: 'muted',
      text: 'Waiting for device',
      dot: true,
    };
  }

  const handleCopyDiagnostics = async () => {
    try {
      const text = generateDiagnosticsText();
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast({ message: 'Diagnostics copied to clipboard', type: 'success' });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ message: 'Could not copy diagnostics', type: 'error' });
    }
  };

  const handleEndSession = () => {
    sessionOrchestrator.disconnect();
    toast({ message: 'Session ended', type: 'info' });
  };

  return (
    <Popover
      align="right"
      trigger={
        <Pill
          variant={pillState.variant}
          dot={pillState.dot}
          spinner={pillState.spinner}
          pulse={pillState.pulse}
          interactive
          className="cursor-pointer"
        >
          {pillState.text}
        </Pill>
      }
    >
      {(close) => (
        <div className="space-y-3.5 text-left select-none">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
            <span className="text-[13px] font-semibold text-[var(--text)]">
              Connection Status
            </span>
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                store.isConnected
                  ? isDirect
                    ? 'bg-[var(--success)]/15 text-[var(--success)]'
                    : 'bg-[var(--warning)]/15 text-[var(--warning)]'
                  : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
              }`}
            >
              {store.isConnected ? (isDirect ? 'Direct LAN' : 'Relayed TURN') : 'Standby'}
            </span>
          </div>

          {store.isConnected && store.remoteDevice ? (
            <div className="space-y-2 text-[12px]">
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5">
                  <Laptop size={14} /> Peer Device
                </span>
                <span className="font-medium text-[var(--text)]">{peerName}</span>
              </div>
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5">
                  {isDirect ? <Wifi size={14} /> : <Radio size={14} />} Link Type
                </span>
                <span className="font-medium text-[var(--text)]">
                  {isDirect ? 'Local P2P (Direct)' : 'TURN Relay (Secure)'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span>RTC State</span>
                <span className="font-mono text-[11px] text-[var(--text)]">{store.webRTCState}</span>
              </div>
            </div>
          ) : store.error ? (
            <div className="flex items-start gap-2 text-[12px] text-[var(--danger)] bg-[var(--danger)]/10 p-2.5 rounded-[var(--r-sm)] border border-[var(--danger)]/20">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{store.error}</span>
            </div>
          ) : (
            <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
              Session is ready. Scan the QR code or share the join link with another device to begin.
            </p>
          )}

          <div className="space-y-1.5 pt-1 border-t border-[var(--border)]">
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              icon={<Copy size={13} />}
              onClick={handleCopyDiagnostics}
            >
              {copied ? 'Copied' : 'Copy Diagnostics'}
            </Button>

            {(store.isConnected || store.sessionId) && (
              <Button
                variant="danger"
                size="sm"
                fullWidth
                icon={<LogOut size={13} />}
                onClick={() => {
                  close();
                  handleEndSession();
                }}
              >
                End Session
              </Button>
            )}
          </div>
        </div>
      )}
    </Popover>
  );
};
