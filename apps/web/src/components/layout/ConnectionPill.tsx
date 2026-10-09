import React, { useState } from 'react';
import { Pill, Popover, Button } from '../../ui';
import { useAppStore } from '../../stores/app-store';
import { sessionOrchestrator } from '../../core/session';
import { generateDiagnosticsText } from '../../ui/diagnostics-helper';
import { useToast } from '../../ui/Toast';
import { Copy, LogOut, Laptop, AlertCircle } from 'lucide-react';

export const ConnectionPill: React.FC = () => {
  const store = useAppStore();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const isRelayed = store.connectionType === 'relayed';
  const isDirect = store.isConnected && !isRelayed;
  const peerName = store.remoteDevice?.name || 'Device';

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
      text: 'Offline',
      dot: true,
    };
  } else if (store.sessionState === 'expired') {
    pillState = {
      variant: 'danger',
      text: 'Ended',
      dot: true,
    };
  } else if (store.webRTCState === 'disconnected') {
    pillState = {
      variant: 'warning',
      text: 'Reconnecting…',
      pulse: true,
      dot: true,
    };
  } else if (store.isConnected) {
    pillState = {
      variant: isDirect ? 'success' : 'warning',
      text: isDirect ? 'Direct' : 'Relayed',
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
      text: 'Pending',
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
      text: 'Standby',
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
          className="cursor-pointer text-[12px] px-2.5 py-0.5"
        >
          <span>{pillState.text}</span>
        </Pill>
      }
    >
      {(close) => (
        <div className="p-3.5 space-y-3 min-w-[240px] text-[13px] text-[var(--text)] select-none">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <span className="font-semibold text-[13px]">Connection</span>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded-full ${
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
            <div className="space-y-1.5 text-[12px] text-[var(--text-muted)]">
              <div className="flex items-center justify-between">
                <span>Remote peer</span>
                <span className="font-medium text-[var(--text)] flex items-center gap-1">
                  <Laptop size={12} />
                  <span>{peerName}</span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Data path</span>
                <span className="font-mono text-[var(--text)]">
                  {isDirect ? 'Direct LAN' : 'Relayed TURN'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Channel mode</span>
                <span className="font-mono text-[var(--text)]">SCTP (3 DataChannels)</span>
              </div>
            </div>
          ) : (
            <div className="text-[12px] text-[var(--text-muted)] flex items-center gap-2">
              <AlertCircle size={14} className="text-[var(--warning)] shrink-0" />
              <span>Awaiting peer connection</span>
            </div>
          )}

          <div className="pt-1 border-t border-[var(--border)] flex flex-col gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              icon={<Copy size={13} />}
              onClick={handleCopyDiagnostics}
            >
              {copied ? 'Copied' : 'Copy diagnostics'}
            </Button>

            {(store.isConnected || store.sessionId) && (
              <Button
                variant="ghost"
                size="sm"
                fullWidth
                icon={<LogOut size={13} />}
                onClick={() => {
                  close();
                  handleEndSession();
                }}
                className="text-[var(--danger)] hover:bg-[var(--danger)]/10"
              >
                End session
              </Button>
            )}
          </div>
        </div>
      )}
    </Popover>
  );
};
