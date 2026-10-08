import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle } from 'lucide-react';
import { Button, Card, IconButton } from '../ui';
import jsQR from 'jsqr';

declare global {
  interface Window {
    BarcodeDetector: any;
  }
}

export function ScanPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'requesting' | 'scanning' | 'error' | 'success'>('requesting');
  const [errorMsg, setErrorMsg] = useState('');
  const navigate = useNavigate();
  const requestRef = useRef<number>(0);
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (requestRef.current) {
      cancelAnimationFrame(requestRef.current);
    }
  }, []);

  const handleDetected = useCallback(
    (urlStr: string) => {
      try {
        const url = new URL(urlStr);
        if (url.pathname.startsWith('/j/') && url.hash) {
          setStatus('success');
          stopStream();
          navigate(url.pathname + url.hash);
        }
      } catch {
        // ignore invalid barcode content
      }
    },
    [navigate, stopStream]
  );

  useEffect(() => {
    const startScanner = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          await videoRef.current.play();
          setStatus('scanning');
          scanFrame();
        }
      } catch {
        setStatus('error');
        setErrorMsg('Camera access was denied or is unavailable on this device.');
      }
    };

    const scanFrame = () => {
      if (!videoRef.current || videoRef.current.readyState !== videoRef.current.HAVE_ENOUGH_DATA) {
        requestRef.current = requestAnimationFrame(scanFrame);
        return;
      }

      if ('BarcodeDetector' in window) {
        try {
          const barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
          barcodeDetector
            .detect(videoRef.current)
            .then((barcodes: any[]) => {
              if (barcodes.length > 0) {
                handleDetected(barcodes[0].rawValue);
                return;
              }
              requestRef.current = requestAnimationFrame(scanFrame);
            })
            .catch(() => {
              requestRef.current = requestAnimationFrame(scanFrame);
            });
          return;
        } catch {
          // fallback to jsQR
        }
      }

      const canvas = canvasRef.current;
      if (canvas && videoRef.current) {
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (code) {
            handleDetected(code.data);
            return;
          }
        }
      }

      requestRef.current = requestAnimationFrame(scanFrame);
    };

    startScanner();

    return () => {
      stopStream();
    };
  }, [handleDetected, stopStream]);

  return (
    <div className="flex flex-col items-center justify-center min-h-[100dvh] p-4 bg-[var(--bg)] font-sans select-none">
      <Card padding="md" className="w-full max-w-sm shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Return to pairing"
            onClick={() => navigate('/')}
          >
            <ArrowLeft size={16} />
          </IconButton>
          <span className="text-[14px] font-semibold text-[var(--text)]">Scan QR Code</span>
          <div className="w-8" />
        </div>

        <p className="text-[12px] text-[var(--text-muted)] text-center">
          Point your camera at the host device pairing screen
        </p>

        {/* Video Camera Container */}
        <div className="relative aspect-square w-full rounded-[var(--r-md)] overflow-hidden bg-black border border-[var(--border)]">
          <video ref={videoRef} className="w-full h-full object-cover" />
          <canvas ref={canvasRef} className="hidden" />

          {status === 'scanning' && (
            <div className="absolute inset-8 border-2 border-[var(--accent)]/80 rounded-[var(--r-md)] pointer-events-none animate-pulse" />
          )}

          {status === 'requesting' && (
            <div className="absolute inset-0 flex items-center justify-center text-[12px] text-[var(--text-muted)]">
              Opening camera…
            </div>
          )}

          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[var(--surface)] text-[var(--danger)] text-[12px] gap-2">
              <AlertCircle size={22} />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <Button
          variant="secondary"
          size="sm"
          fullWidth
          icon={<ArrowLeft size={14} />}
          onClick={() => navigate('/')}
        >
          Back to pairing
        </Button>
      </Card>
    </div>
  );
}
