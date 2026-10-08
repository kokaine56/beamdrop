import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import { useNavigate } from 'react-router-dom';
import { Copy, Camera, Shield, RefreshCw, AlertCircle, Check } from 'lucide-react';
import { Button, Card, Skeleton, Progress } from '../../ui';
import { useAppStore } from '../../stores/app-store';
import { sessionOrchestrator } from '../../core/session';
import { useToast } from '../../ui/Toast';

const SESSION_TTL_SECONDS = 300; // 5 minutes expiry

export const StartPairScreen: React.FC = () => {
  const store = useAppStore();
  const navigate = useNavigate();
  const { toast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [copied, setCopied] = useState(false);
  const [timeLeft, setTimeLeft] = useState(SESSION_TTL_SECONDS);
  const [isExpired, setIsExpired] = useState(false);
  const [serverWakingUp, setServerWakingUp] = useState(false);

  // Initialize Host Session if not already initialized and not a guest
  useEffect(() => {
    if (store.role !== 'guest' && !store.sessionId && !store.isLoading) {
      sessionOrchestrator.startAsHost();
    }
  }, [store.role, store.sessionId, store.isLoading]);

  // Monitor loading time for "Server waking up" notice
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    if (store.isLoading) {
      timeout = setTimeout(() => {
        setServerWakingUp(true);
      }, 4000);
    } else {
      setServerWakingUp(false);
    }
    return () => clearTimeout(timeout);
  }, [store.isLoading]);

  // Reset expiry timer when new QR URL arrives
  useEffect(() => {
    if (store.qrUrl) {
      setTimeLeft(SESSION_TTL_SECONDS);
      setIsExpired(false);
    }
  }, [store.qrUrl]);

  // Countdown timer
  useEffect(() => {
    if (!store.qrUrl || isExpired) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          setIsExpired(true);
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [store.qrUrl, isExpired]);

  // Render QR Canvas
  useEffect(() => {
    if (canvasRef.current && store.qrUrl && !isExpired) {
      QRCode.toCanvas(canvasRef.current, store.qrUrl, {
        width: 260,
        margin: 2,
        color: {
          dark: '#07080C',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      }).catch((err) => {
        console.error('Failed to render QR code:', err);
      });
    }
  }, [store.qrUrl, isExpired]);

  const handleCopyLink = async () => {
    if (!store.qrUrl) return;
    try {
      await navigator.clipboard.writeText(store.qrUrl);
      setCopied(true);
      toast({ message: 'Pairing link copied to clipboard', type: 'success' });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ message: 'Failed to copy link', type: 'error' });
    }
  };

  const handleRegenerate = async () => {
    setIsExpired(false);
    setTimeLeft(SESSION_TTL_SECONDS);
    await sessionOrchestrator.startAsHost();
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const expiryPercentage = (timeLeft / SESSION_TTL_SECONDS) * 100;

  return (
    <div className="w-full flex-1 flex flex-col justify-center items-center px-4 py-6 sm:py-10 max-w-[1040px] mx-auto select-none">
      {/* Server waking up banner */}
      {serverWakingUp && (
        <div className="w-full max-w-md mb-6 p-3 rounded-[var(--r-md)] bg-[var(--warning)]/10 border border-[var(--warning)]/20 text-[var(--warning)] text-[13px] flex items-center gap-2.5 animate-in fade-in">
          <AlertCircle size={16} className="shrink-0" />
          <span>Server is waking up… this can take ~30 s on free tier hosting.</span>
        </div>
      )}

      {/* Main Grid: Single Column Mobile, Two Column Desktop */}
      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left Column: Headline, Steps & Explainer */}
        <div className="lg:col-span-7 space-y-6 text-center lg:text-left">
          <div className="space-y-2">
            <h1 className="text-[22px] sm:text-[28px] font-semibold tracking-tight text-[var(--text)]">
              Connect a device
            </h1>
            <p className="text-[14px] sm:text-[15px] text-[var(--text-muted)] leading-relaxed max-w-md mx-auto lg:mx-0">
              Scan the code with your other device. No account, no install.
            </p>
          </div>

          {/* Steps List */}
          <div className="hidden lg:block space-y-3 pt-2">
            <div className="flex items-start gap-3 text-[14px]">
              <span className="w-6 h-6 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--accent)] font-semibold text-[12px] flex items-center justify-center shrink-0">
                1
              </span>
              <span className="text-[var(--text)] pt-0.5">
                Open BeamDrop on your phone or other device
              </span>
            </div>
            <div className="flex items-start gap-3 text-[14px]">
              <span className="w-6 h-6 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--accent)] font-semibold text-[12px] flex items-center justify-center shrink-0">
                2
              </span>
              <span className="text-[var(--text)] pt-0.5">
                Scan the QR code on this screen
              </span>
            </div>
            <div className="flex items-start gap-3 text-[14px]">
              <span className="w-6 h-6 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--accent)] font-semibold text-[12px] flex items-center justify-center shrink-0">
                3
              </span>
              <span className="text-[var(--text)] pt-0.5">
                Approve the connection prompt here
              </span>
            </div>
          </div>

          {/* Privacy Note */}
          <div className="flex items-center justify-center lg:justify-start gap-2 text-[12px] text-[var(--text-muted)] pt-1">
            <Shield size={14} className="text-[var(--success)] shrink-0" />
            <span>Files go directly between your devices, end-to-end encrypted.</span>
          </div>
        </div>

        {/* Right Column: QR Card & Actions */}
        <div className="lg:col-span-5 flex flex-col items-center">
          <Card padding="md" className="w-full max-w-[340px] flex flex-col items-center p-5 sm:p-6 bg-[var(--surface)] shadow-xl">
            {/* QR Card Container */}
            <div className="relative w-[240px] h-[240px] sm:w-[260px] sm:h-[260px] rounded-[var(--r-md)] bg-white p-2.5 flex items-center justify-center overflow-hidden shadow-inner">
              {store.isLoading || !store.qrUrl ? (
                <div className="flex flex-col items-center gap-3">
                  <Skeleton width={220} height={220} rounded="sm" />
                </div>
              ) : isExpired ? (
                <div className="absolute inset-0 bg-white/95 backdrop-blur-xs flex flex-col items-center justify-center p-4 text-center">
                  <p className="text-[14px] font-semibold text-black mb-1">Code Expired</p>
                  <p className="text-[12px] text-gray-500 mb-4">
                    QR codes expire for security after 5 minutes.
                  </p>
                  <Button variant="primary" size="sm" icon={<RefreshCw size={14} />} onClick={handleRegenerate}>
                    Generate new code
                  </Button>
                </div>
              ) : (
                <canvas ref={canvasRef} className="w-full h-full object-contain" />
              )}
            </div>

            {/* Expiry Bar & Time */}
            {store.qrUrl && !isExpired && (
              <div className="w-full mt-4 space-y-1.5">
                <Progress value={expiryPercentage} variant="accent" size="sm" />
                <div className="flex justify-between items-center text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                  <span>Session Key Expiry</span>
                  <span>Expires in {formatTime(timeLeft)}</span>
                </div>
              </div>
            )}

            {/* Action Buttons: Copy link & Scan a code instead */}
            <div className="w-full mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                icon={copied ? <Check size={14} className="text-[var(--success)]" /> : <Copy size={14} />}
                onClick={handleCopyLink}
                disabled={!store.qrUrl || isExpired}
              >
                {copied ? 'Copied' : 'Copy link'}
              </Button>

              <Button
                variant="secondary"
                size="sm"
                fullWidth
                icon={<Camera size={14} />}
                onClick={() => navigate('/scan')}
              >
                Scan code
              </Button>
            </div>
          </Card>

          {/* Compact steps line for mobile (≤640px) */}
          <div className="block lg:hidden mt-5 text-center text-[12px] text-[var(--text-muted)] leading-relaxed max-w-xs">
            1 Open BeamDrop · 2 Scan · 3 Approve
          </div>
        </div>
      </div>
    </div>
  );
};
