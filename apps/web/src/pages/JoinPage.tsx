import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, Button, Stepper, type StepItem } from '../ui';
import { useAppStore } from '../stores/app-store';
import { sessionOrchestrator } from '../core/session';
import { generateDiagnosticsText } from '../ui/diagnostics-helper';
import { useToast } from '../ui/Toast';
import { ArrowLeft, Copy, RefreshCw, ArrowUpDown } from 'lucide-react';

export function JoinPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  // Reactive state from Zustand store
  const isConnected = useAppStore((s) => s.isConnected);
  const sessionState = useAppStore((s) => s.sessionState);
  const remoteDevice = useAppStore((s) => s.remoteDevice);
  const storeError = useAppStore((s) => s.error);

  const [localError, setLocalError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [joinAttempted, setJoinAttempted] = useState(false);
  const secretRef = useRef<string>('');
  const hasMountedRef = useRef(false);

  // Navigate to workspace immediately once connected
  useEffect(() => {
    if (isConnected) {
      navigate('/', { replace: true });
    }
  }, [isConnected, navigate]);

  const executeJoin = useCallback(async (sid: string, secret: string) => {
    setLocalError(null);
    setIsConnecting(true);
    setJoinAttempted(false);

    try {
      useAppStore.getState().setRole('guest');
      await sessionOrchestrator.joinSession(sid, secret);
      setJoinAttempted(true);
    } catch (err: any) {
      setLocalError(err?.message || 'Could not reach server. Please check your network.');
    } finally {
      setIsConnecting(false);
    }
  }, []);

  useEffect(() => {
    if (hasMountedRef.current) return;
    hasMountedRef.current = true;

    if (!sessionId) {
      setLocalError('Invalid session link.');
      return;
    }

    // Try reading secret from hash, query param, or sessionStorage
    const urlParams = new URLSearchParams(window.location.search);
    let fragment =
      window.location.hash.slice(1) ||
      urlParams.get('secret') ||
      urlParams.get('s') ||
      sessionStorage.getItem(`beamdrop_secret_${sessionId}`) ||
      '';

    if (!fragment) {
      setLocalError('Missing session security secret.');
      return;
    }

    secretRef.current = fragment;
    try {
      sessionStorage.setItem(`beamdrop_secret_${sessionId}`, fragment);
      // Clean hash from URL for privacy while keeping secret cached
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // Ignore storage/history exceptions
    }

    executeJoin(sessionId, fragment);
  }, [sessionId, executeJoin]);

  const handleCopyDiagnostics = async () => {
    try {
      const text = generateDiagnosticsText();
      await navigator.clipboard.writeText(text);
      toast({ message: 'Diagnostics copied to clipboard', type: 'success' });
    } catch {
      toast({ message: 'Failed to copy diagnostics', type: 'error' });
    }
  };

  const handleRetry = () => {
    const secret = secretRef.current || sessionStorage.getItem(`beamdrop_secret_${sessionId}`);
    if (sessionId && secret) {
      executeJoin(sessionId, secret);
    }
  };

  // Derive active stage reactively from session state
  let currentStage: 1 | 2 | 3 | 4 = 1;
  if (isConnected || sessionState === 'approved') {
    currentStage = 4;
  } else if (sessionState === 'claimed' || joinAttempted) {
    currentStage = 3;
  } else if (isConnecting) {
    currentStage = 2;
  } else {
    currentStage = 1;
  }

  const hostDeviceName = remoteDevice?.name || 'host';
  const errorMessage =
    localError ||
    (sessionState === 'denied'
      ? storeError || 'The connection request was declined by the host.'
      : storeError);

  // Build steps array for the Stepper component
  const steps: StepItem[] = [
    {
      id: 'step-1',
      label: 'Reaching server',
      description: currentStage === 1 && !errorMessage ? 'Connecting to local signaling hub…' : undefined,
      state: errorMessage && currentStage === 1 ? 'error' : currentStage > 1 ? 'completed' : 'current',
    },
    {
      id: 'step-2',
      label: 'Joining session',
      description: currentStage === 2 && !errorMessage ? 'Verifying session token…' : undefined,
      state: errorMessage && currentStage === 2 ? 'error' : currentStage > 2 ? 'completed' : currentStage === 2 ? 'current' : 'pending',
    },
    {
      id: 'step-3',
      label: `Waiting for ${hostDeviceName} to approve`,
      description: currentStage === 3 && !errorMessage ? 'Please accept the prompt on the host device.' : undefined,
      state: errorMessage && currentStage === 3 ? 'error' : currentStage > 3 ? 'completed' : currentStage === 3 ? 'current' : 'pending',
    },
    {
      id: 'step-4',
      label: 'Connecting securely',
      description: currentStage === 4 && !errorMessage ? 'Establishing direct peer-to-peer data channel…' : undefined,
      state: errorMessage && currentStage === 4 ? 'error' : currentStage === 4 ? 'current' : 'pending',
    },
  ];

  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center p-4 bg-[var(--bg)] select-none">
      <Card padding="lg" className="w-full max-w-[420px] shadow-2xl border-[var(--border)]">
        {/* Header with App Logo */}
        <div className="flex items-center gap-2.5 pb-5 mb-5 border-b border-[var(--border)]">
          <div className="w-6 h-6 rounded-[var(--r-sm)] bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)] flex items-center justify-center">
            <ArrowUpDown size={14} strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="text-[16px] font-semibold text-[var(--text)] leading-none">
              Joining Session
            </h1>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              Establishing peer-to-peer link
            </p>
          </div>
        </div>

        {/* Stepper Display */}
        <div className="py-2">
          <Stepper steps={steps} />
        </div>

        {/* Error Details if Present */}
        {errorMessage && (
          <div className="mt-5 p-3.5 bg-[var(--danger)]/10 border border-[var(--danger)]/25 rounded-[var(--r-md)] text-[13px] text-[var(--danger)] leading-relaxed animate-in fade-in">
            <p className="font-semibold mb-0.5">Connection Failed</p>
            <p className="text-[12px] opacity-90">{errorMessage}</p>
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 pt-4 border-t border-[var(--border)] flex flex-col gap-2">
          {errorMessage ? (
            <>
              <Button
                variant="primary"
                fullWidth
                icon={<RefreshCw size={14} />}
                onClick={handleRetry}
              >
                Try again
              </Button>
              <Button
                variant="secondary"
                fullWidth
                icon={<Copy size={14} />}
                onClick={handleCopyDiagnostics}
              >
                Copy diagnostics
              </Button>
              <Button
                variant="ghost"
                fullWidth
                icon={<ArrowLeft size={14} />}
                onClick={() => {
                  sessionOrchestrator.disconnect();
                  navigate('/');
                }}
              >
                Return to home
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              fullWidth
              icon={<ArrowLeft size={14} />}
              onClick={() => {
                sessionOrchestrator.disconnect();
                navigate('/');
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
