import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import QRCode from 'qrcode';

interface QRCodeDisplayProps {
  url: string;
  interfaceName?: string | null;
}

export function QRCodeDisplay({ url, interfaceName }: QRCodeDisplayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current && url) {
      QRCode.toCanvas(canvasRef.current, url, {
        width: 240,
        margin: 2,
        color: {
          dark: '#07080C',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      });
    }
  }, [url]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // fallback
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, ease: [0.4, 0, 0.2, 1] }}
      className="flex flex-col items-center gap-8"
    >
      {/* QR Card */}
      <div className="relative">
        <div className="qr-container relative overflow-hidden">
          <canvas ref={canvasRef} />
          <div className="qr-scan-line" />
        </div>

        {/* Corner accents */}
        <div className="absolute -top-1 -left-1 w-6 h-6 border-t-2 border-l-2 rounded-tl-lg" style={{ borderColor: '#6366F1' }} />
        <div className="absolute -top-1 -right-1 w-6 h-6 border-t-2 border-r-2 rounded-tr-lg" style={{ borderColor: '#6366F1' }} />
        <div className="absolute -bottom-1 -left-1 w-6 h-6 border-b-2 border-l-2 rounded-bl-lg" style={{ borderColor: '#6366F1' }} />
        <div className="absolute -bottom-1 -right-1 w-6 h-6 border-b-2 border-r-2 rounded-br-lg" style={{ borderColor: '#6366F1' }} />
      </div>

      {/* Instructions */}
      <div className="text-center">
        <h2 className="text-xl font-semibold mb-2" style={{ color: '#F1F2F4' }}>
          BeamDrop is ready
        </h2>
        <p className="text-sm mb-1" style={{ color: '#8B8F9A' }}>
          Scan the QR code with your phone
        </p>
        <p className="text-xs" style={{ color: '#5C5F6A' }}>
          Both devices must be connected to the same network.
        </p>
      </div>

      {/* Link Share */}
      <div
        className="flex flex-col items-start gap-2 w-full max-w-sm px-4 py-3 rounded-xl cursor-pointer transition-all hover:opacity-90"
        style={{
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid rgba(255, 255, 255, 0.06)',
        }}
        onClick={handleCopyLink}
      >
        <div className="flex items-center justify-between w-full">
          <span className="text-xs font-mono truncate" style={{ color: '#8B8F9A' }}>
            {url}
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="9" y="9" width="13" height="13" rx="2" stroke="#5C5F6A" strokeWidth="1.5"/>
            <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke="#5C5F6A" strokeWidth="1.5"/>
          </svg>
        </div>
        
        {url.includes('://') && !url.includes('localhost') && (
          <div className="flex flex-col w-full mt-2 pt-2" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <div className="flex justify-between w-full">
              <span className="text-xs" style={{ color: '#5C5F6A' }}>Network:</span>
              <span className="text-xs" style={{ color: '#8B8F9A' }}>
                {interfaceName ? (interfaceName.toLowerCase().includes('usb') || interfaceName.toLowerCase().includes('rndis') || interfaceName.toLowerCase().includes('tether') ? 'USB Tethering' : 'Local Network') : 'Local Network / Hotspot'}
              </span>
            </div>
            {interfaceName && (
              <div className="flex justify-between w-full mt-1">
                <span className="text-xs" style={{ color: '#5C5F6A' }}>Interface:</span>
                <span className="text-xs font-mono truncate max-w-[120px] text-right" style={{ color: '#8B8F9A' }}>{interfaceName}</span>
              </div>
            )}
            <div className="flex justify-between w-full mt-1">
              <span className="text-xs" style={{ color: '#5C5F6A' }}>Local IP:</span>
              <span className="text-xs font-mono" style={{ color: '#8B8F9A' }}>{new URL(url).hostname}</span>
            </div>
            <div className="flex justify-between w-full mt-1">
              <span className="text-xs" style={{ color: '#5C5F6A' }}>Port:</span>
              <span className="text-xs font-mono" style={{ color: '#8B8F9A' }}>{new URL(url).port || '80'}</span>
            </div>
          </div>
        )}
      </div>

      {url.includes('://') && !url.includes('localhost') && (
        <div className="text-center w-full max-w-sm mt-1 px-4 py-3 rounded-lg" style={{ background: 'rgba(251, 191, 36, 0.1)', border: '1px solid rgba(251, 191, 36, 0.2)' }}>
          <p className="text-xs" style={{ color: '#FBBF24' }}>
            <strong>Connection timing out?</strong><br />
            Make sure Windows Firewall allows inbound connections for port {new URL(url).port || '80'} on Private Networks.
          </p>
        </div>
      )}

      {/* Status indicator */}
      <div className="flex items-center gap-2 mt-2">
        <div className="status-dot connecting" />
        <span className="text-xs font-medium" style={{ color: '#FBBF24' }}>
          Waiting for device to connect...
        </span>
      </div>
    </motion.div>
  );
}
