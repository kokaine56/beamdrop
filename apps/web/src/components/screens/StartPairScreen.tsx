import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import { useNavigate } from 'react-router-dom';
import {
  Copy,
  Camera,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
  Check,
  Lock,
  AlertTriangle,
  Download,
  Network,
  Globe,
  Loader2,
} from 'lucide-react';
import { Button, Skeleton } from '../../ui';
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
  const [tunnelStarting, setTunnelStarting] = useState(false);

  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';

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
        width: 220,
        margin: 1,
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

  const handleStartTunnel = async () => {
    setTunnelStarting(true);
    try {
      const res = await fetch('/api/v1/tunnel/start', { method: 'POST' });
      const data = await res.json();
      if (data.url) {
        store.setTunnelInfo({ tunnelUrl: data.url, tunnelActive: true, tunnelAvailable: true });
        store.setLinkMode('tunnel');
        toast({ message: 'Verified secure tunnel active', type: 'success' });
      } else {
        toast({ message: 'Could not start secure tunnel', type: 'error' });
      }
    } catch {
      toast({ message: 'Failed to contact tunnel manager', type: 'error' });
    } finally {
      setTunnelStarting(false);
    }
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const expiryPercentage = (timeLeft / SESSION_TTL_SECONDS) * 100;

  // Extract current host from qrUrl
  let currentHost = '';
  try {
    if (store.qrUrl) {
      currentHost = new URL(store.qrUrl).hostname;
    }
  } catch {
    // ignore
  }

  const isTunnelActive = store.linkMode === 'tunnel' && Boolean(store.tunnelUrl && store.tunnelActive);

  return (
    <div className="w-full flex-1 flex flex-col justify-center items-center px-4 py-6 sm:py-10 max-w-[880px] mx-auto select-none">
      {/* Server waking up banner */}
      {serverWakingUp && (
        <div className="w-full max-w-md mb-6 p-3 rounded-[var(--r-md)] bg-[var(--warning)]/10 border border-[var(--warning)]/20 text-[var(--warning)] text-[13px] flex items-center gap-2.5 animate-in fade-in">
          <AlertCircle size={16} className="shrink-0" />
          <span>Server is waking up… this can take ~30 s on free tier hosting.</span>
        </div>
      )}

      {/* Main Container: Two-column desktop, single column mobile */}
      <div className="w-full grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-10 items-center">
        {/* Left Column: Heading and steps */}
        <div className="md:col-span-7 space-y-5 text-center md:text-left">
          <div className="space-y-2">
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-[var(--text)]">
              Connect a device
            </h1>
            <p className="text-[14px] text-[var(--text-muted)] leading-relaxed max-w-md mx-auto md:mx-0">
              Scan the QR code with your phone or other device to establish a direct peer-to-peer connection.
            </p>
          </div>

          {/* Steps List */}
          <div className="hidden md:block space-y-3.5 pt-1">
            <div className="flex items-start gap-3.5 text-[13.5px]">
              <span className="w-6 h-6 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] font-semibold text-[11.5px] flex items-center justify-center shrink-0">
                1
              </span>
              <span className="text-[var(--text)] pt-0.5">
                Open BeamDrop on your phone camera or QR scanner
              </span>
            </div>
            <div className="flex items-start gap-3.5 text-[13.5px]">
              <span className="w-6 h-6 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] font-semibold text-[11.5px] flex items-center justify-center shrink-0">
                2
              </span>
              <span className="text-[var(--text)] pt-0.5">
                Scan the QR code shown on screen
              </span>
            </div>
            <div className="flex items-start gap-3.5 text-[13.5px]">
              <span className="w-6 h-6 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] font-semibold text-[11.5px] flex items-center justify-center shrink-0">
                3
              </span>
              <span className="text-[var(--text)] pt-0.5">
                Approve the connection prompt to begin transferring
              </span>
            </div>
          </div>

          {/* Network Interface Switcher (LAN mode only) */}
          {store.linkMode === 'lan' && store.availableInterfaces.length > 1 && (
            <div className="p-3.5 rounded-[16px] bg-[var(--surface-2)] border border-[var(--border)] max-w-md mx-auto md:mx-0 text-left">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[12px] font-medium text-[var(--text)] flex items-center gap-1.5">
                  <Network size={13} className="text-[var(--accent)]" /> Network Interface
                </span>
                <span className="text-[11px] text-[var(--text-muted)] font-medium">Multiple LAN adapters</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {store.availableInterfaces.map((iface) => (
                  <button
                    key={iface.ip}
                    type="button"
                    onClick={() => store.switchInterfaceIp(iface.ip)}
                    className={`px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium cursor-pointer transition-colors border ${
                      currentHost === iface.ip
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)] font-semibold'
                        : 'bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
                    }`}
                  >
                    {iface.name}: {iface.ip}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Compact QR & Session Controls */}
        <div className="md:col-span-5 flex flex-col items-center">
          <div className="w-full max-w-[280px] sm:max-w-[300px] flex flex-col items-center gap-3">
            {/* 1. Header Details: Status Badge & Target Info */}
            <div className="w-full flex items-center justify-between gap-2 text-[11.5px] px-1">
              <div className="flex items-center gap-1.5">
                {isTunnelActive ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--success)]/10 border border-[var(--success)]/20 text-[var(--success)] font-semibold text-[11px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)] animate-pulse" />
                    Verified SSL
                  </span>
                ) : isHttps ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--success)]/10 border border-[var(--success)]/20 text-[var(--success)] font-medium text-[11px]">
                    <Lock size={10} />
                    Secure LAN
                  </span>
                ) : (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--warning)]/10 border border-[var(--warning)]/20 text-[var(--warning)] font-medium text-[11px]"
                    title="Files > 256 MB require HTTPS on mobile"
                  >
                    <AlertTriangle size={10} />
                    HTTP LAN
                  </span>
                )}
              </div>

              <span className="text-[11.5px] font-medium text-[var(--text-muted)] truncate max-w-[140px]" title={currentHost}>
                {isTunnelActive ? 'Zero Warnings' : (store.selectedInterface || currentHost)}
              </span>
            </div>

            {/* 2. Connection Security Mode Switcher */}
            {store.tunnelAvailable && (
              <div className="w-full p-1 rounded-[12px] bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-1 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => store.setLinkMode('tunnel')}
                  className={`flex-1 py-1.5 px-2 rounded-[8px] font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    store.linkMode === 'tunnel'
                      ? 'bg-[var(--surface)] text-[var(--success)] border border-[var(--border)] shadow-xs font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                  title="Uses a publicly trusted HTTPS certificate with zero mobile warnings"
                >
                  <ShieldCheck size={12} className={store.linkMode === 'tunnel' ? 'text-[var(--success)]' : ''} />
                  <span>Secure SSL</span>
                </button>
                <button
                  type="button"
                  onClick={() => store.setLinkMode('lan')}
                  className={`flex-1 py-1.5 px-2 rounded-[8px] font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    store.linkMode === 'lan'
                      ? 'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-xs font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                  title="Direct local network transfer"
                >
                  <Network size={12} />
                  <span>Direct LAN</span>
                </button>
              </div>
            )}

            {/* 3. Activate Tunnel Link (if available but inactive) */}
            {store.tunnelAvailable && !store.tunnelActive && store.linkMode === 'tunnel' && (
              <div className="w-full">
                <button
                  type="button"
                  onClick={handleStartTunnel}
                  disabled={tunnelStarting}
                  className="w-full py-1.5 px-3 rounded-[10px] bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)] text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {tunnelStarting ? <Loader2 size={12} className="animate-spin" /> : <Globe size={12} />}
                  <span>{tunnelStarting ? 'Starting Verified SSL…' : 'Activate Verified SSL (No Warnings)'}</span>
                </button>
              </div>
            )}

            {/* 4. The Dedicated QR Code Card: Contains ONLY the QR code */}
            <div className="relative w-[236px] h-[236px] sm:w-[248px] sm:h-[248px] rounded-[20px] bg-white border border-[var(--border)] shadow-md p-3.5 sm:p-4 flex items-center justify-center overflow-hidden">
              {store.isLoading || !store.qrUrl ? (
                <div className="flex flex-col items-center justify-center w-full h-full">
                  <Skeleton width={200} height={200} rounded="sm" />
                </div>
              ) : isExpired ? (
                <div className="absolute inset-0 bg-white/95 rounded-[20px] flex flex-col items-center justify-center p-4 text-center backdrop-blur-xs">
                  <p className="text-[13px] font-semibold text-black mb-1">Code Expired</p>
                  <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">
                    QR codes expire after 5 minutes for security.
                  </p>
                  <Button variant="primary" size="sm" icon={<RefreshCw size={13} />} onClick={handleRegenerate}>
                    Generate new code
                  </Button>
                </div>
              ) : (
                <canvas ref={canvasRef} className="w-full h-full object-contain block" />
              )}
            </div>

            {/* 5. Expiry Progress Bar & Session Key Readout (Outside Card) */}
            {store.qrUrl && !isExpired && (
              <div className="w-full space-y-1.5 px-1">
                <div className="w-full h-1 bg-[var(--surface-2)] rounded-full overflow-hidden shrink-0">
                  <div
                    className="h-full bg-[var(--accent)] rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, expiryPercentage))}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[11px] text-[var(--text-muted)] font-medium tabular-nums">
                  <span>Session Key</span>
                  <span>Expires in {formatTime(timeLeft)}</span>
                </div>
              </div>
            )}

            {/* 6. Action Buttons: Copy link & Scan code (Outside Card) */}
            <div className="w-full grid grid-cols-2 gap-2 pt-0.5">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                icon={copied ? <Check size={13} className="text-[var(--success)]" /> : <Copy size={13} />}
                onClick={handleCopyLink}
                disabled={!store.qrUrl || isExpired}
                className="h-8.5 rounded-[10px] text-[12.5px] font-medium"
              >
                {copied ? 'Copied' : 'Copy link'}
              </Button>

              <Button
                variant="secondary"
                size="sm"
                fullWidth
                icon={<Camera size={13} />}
                onClick={() => navigate('/scan')}
                className="h-8.5 rounded-[10px] text-[12.5px] font-medium"
              >
                Scan code
              </Button>
            </div>

            {/* 7. Security Feedback & Direct LAN Notice (Outside Card) */}
            {isTunnelActive ? (
              <div className="w-full py-0.5 text-center space-y-0.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] font-medium">
                  <ShieldCheck size={13} className="text-[var(--success)]" />
                  <span>Verified SSL active · Opens with lock icon on phones</span>
                </span>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-tight">
                  Both devices must be connected to the same local Wi-Fi.
                </p>
              </div>
            ) : store.linkMode === 'lan' ? (
              <div className="w-full p-2.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--border)] text-[11.5px] text-[var(--text-muted)] leading-relaxed text-left space-y-1">
                <div className="flex items-center gap-1.5 text-[var(--text)] font-semibold text-[11.5px]">
                  <AlertCircle size={13} className="text-[var(--warning)] shrink-0" />
                  <span>Direct LAN Notice</span>
                </div>
                <p className="text-[11px] leading-normal text-[var(--text-muted)]">
                  If your phone displays <i>"Insecure website"</i>, tap <b>Advanced → Proceed to {currentHost || 'device'}</b> to connect.
                </p>
              </div>
            ) : null}

            {/* 8. Download Root CA Certificate Action (Outside Card) */}
            {store.hasCaCert && (
              <div className="w-full pt-0.5 text-center">
                <a
                  href="/api/v1/ca.crt"
                  download="beamdrop-ca.crt"
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                  title="Install this Root CA on Android once to enable full OPFS trust"
                >
                  <Download size={13} />
                  <span>Download Root CA Certificate</span>
                </a>
              </div>
            )}
          </div>

          {/* Compact steps line for mobile (≤640px) */}
          <div className="block md:hidden mt-3 text-center text-[11.5px] text-[var(--text-muted)] font-medium leading-relaxed">
            1 Scan · 2 Connect · 3 Transfer
          </div>
        </div>
      </div>
    </div>
  );
};
