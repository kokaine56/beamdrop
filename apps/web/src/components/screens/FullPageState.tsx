import React, { useState } from 'react';
import { Button, Card } from '../../ui';
import { generateDiagnosticsText } from '../../ui/diagnostics-helper';
import { useToast } from '../../ui/Toast';
import { AlertCircle, Clock, Copy, Plus, RefreshCw, XCircle, AlertTriangle } from 'lucide-react';

export type FullPageStateKind =
  | 'unsupported'
  | 'session_ended'
  | 'session_expired'
  | 'server_unreachable'
  | 'connection_failed';

export interface FullPageStateProps {
  kind: FullPageStateKind;
  errorMessage?: string;
  onPrimaryAction: () => void;
  onSecondaryAction?: () => void;
}

export const FullPageState: React.FC<FullPageStateProps> = ({
  kind,
  errorMessage,
  onPrimaryAction,
}) => {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopyDiagnostics = async () => {
    try {
      const text = generateDiagnosticsText();
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast({ message: 'Diagnostics copied to clipboard', type: 'success' });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ message: 'Failed to copy diagnostics', type: 'error' });
    }
  };

  const configMap: Record<
    FullPageStateKind,
    {
      icon: React.ReactNode;
      title: string;
      description: string;
      primaryLabel: string;
      primaryIcon: React.ReactNode;
      showDiagnostics: boolean;
    }
  > = {
    unsupported: {
      icon: <AlertTriangle size={24} className="text-[var(--warning)]" />,
      title: 'Unsupported Browser',
      description:
        'Your browser does not support WebRTC DataChannels required for encrypted peer-to-peer transfers.',
      primaryLabel: 'Try Chrome or Safari',
      primaryIcon: <RefreshCw size={14} />,
      showDiagnostics: true,
    },
    session_ended: {
      icon: <XCircle size={24} className="text-[var(--text-muted)]" />,
      title: 'Session Ended',
      description: 'The connection has been closed by either you or your peer.',
      primaryLabel: 'New session',
      primaryIcon: <Plus size={14} />,
      showDiagnostics: false,
    },
    session_expired: {
      icon: <Clock size={24} className="text-[var(--warning)]" />,
      title: 'Session Expired',
      description:
        'The pairing window expired for security. Start a new session to connect your devices.',
      primaryLabel: 'New session',
      primaryIcon: <Plus size={14} />,
      showDiagnostics: false,
    },
    server_unreachable: {
      icon: <AlertCircle size={24} className="text-[var(--danger)]" />,
      title: 'Couldn’t Reach Server',
      description:
        errorMessage ||
        'Couldn’t reach the server — it may be waking up. Try again in a few seconds.',
      primaryLabel: 'Retry connection',
      primaryIcon: <RefreshCw size={14} />,
      showDiagnostics: true,
    },
    connection_failed: {
      icon: <XCircle size={24} className="text-[var(--danger)]" />,
      title: 'Connection Failed',
      description:
        errorMessage ||
        'Couldn’t connect to your other device. This network may block direct peer-to-peer connections.',
      primaryLabel: 'Try again',
      primaryIcon: <RefreshCw size={14} />,
      showDiagnostics: true,
    },
  };

  const item = configMap[kind];

  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center p-4 bg-[var(--bg)] select-none">
      <Card padding="lg" className="w-full max-w-[400px] text-center shadow-2xl space-y-5">
        <div className="w-12 h-12 rounded-full bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center mx-auto">
          {item.icon}
        </div>

        <div className="space-y-1.5">
          <h2 className="text-[18px] font-semibold text-[var(--text)]">{item.title}</h2>
          <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">
            {item.description}
          </p>
        </div>

        <div className="space-y-2.5 pt-2">
          <Button
            variant="primary"
            size="md"
            fullWidth
            icon={item.primaryIcon}
            onClick={onPrimaryAction}
          >
            {item.primaryLabel}
          </Button>

          {item.showDiagnostics && (
            <Button
              variant="secondary"
              size="md"
              fullWidth
              icon={<Copy size={14} />}
              onClick={handleCopyDiagnostics}
            >
              {copied ? 'Copied' : 'Copy diagnostics'}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
};
