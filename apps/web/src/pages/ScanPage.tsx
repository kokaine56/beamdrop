import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import jsQR from 'jsqr';

// Declare experimental BarcodeDetector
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

  const handleDetected = useCallback((urlStr: string) => {
    try {
      const url = new URL(urlStr);
      // Validate it's a join URL
      if (url.pathname.startsWith('/j/') && url.hash) {
        setStatus('success');
        stopStream();
        // Use navigate to trigger React Router instead of full reload
        navigate(url.pathname + url.hash);
      }
    } catch {
      // Not a valid URL, ignore
    }
  }, [navigate, stopStream]);

  useEffect(() => {
    const startScanner = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' }
        });
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true'); // required to tell iOS safari we don't want fullscreen
          await videoRef.current.play();
          setStatus('scanning');
          scanFrame();
        }
      } catch (err) {
        setStatus('error');
        setErrorMsg('Camera access denied or unavailable.');
      }
    };

    const scanFrame = async () => {
      if (!videoRef.current || videoRef.current.readyState !== videoRef.current.HAVE_ENOUGH_DATA) {
        requestRef.current = requestAnimationFrame(scanFrame);
        return;
      }

      // Try native BarcodeDetector first
      if ('BarcodeDetector' in window) {
        try {
          const barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
          const barcodes = await barcodeDetector.detect(videoRef.current);
          if (barcodes.length > 0) {
            handleDetected(barcodes[0].rawValue);
            return;
          }
        } catch (e) {
          // Fallback to jsQR on error
        }
      }

      // Fallback to jsQR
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
      
      if (status !== 'success') {
         requestRef.current = requestAnimationFrame(scanFrame);
      }
    };

    startScanner();

    return () => {
      stopStream();
    };
  }, [handleDetected, stopStream, status]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col items-center justify-center px-6"
      style={{ minHeight: 'calc(100vh - 80px)' }}
    >
      <div className="glass-card-static p-6 text-center max-w-sm w-full flex flex-col items-center">
        <h2 className="text-2xl font-bold mb-4" style={{ color: '#F1F2F4' }}>Scan QR Code</h2>
        
        <div className="relative w-full aspect-square bg-black rounded-xl overflow-hidden mb-6" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
          {status === 'requesting' && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">
              Requesting camera...
            </div>
          )}
          {status === 'error' && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-red-400 p-4 text-center">
              {errorMsg}
            </div>
          )}
          <video
            ref={videoRef}
            className="w-full h-full object-cover"
            style={{ display: status === 'scanning' ? 'block' : 'none' }}
          />
          <canvas ref={canvasRef} className="hidden" />
          
          {status === 'scanning' && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="w-full h-full border-[3px] border-indigo-500/50 rounded-xl" style={{ clipPath: 'polygon(0 0, 20% 0, 20% 100%, 0 100%, 0 0, 80% 0, 100% 0, 100% 20%, 0 20%, 0 80%, 100% 80%, 100% 100%, 80% 100%, 80% 0)' /* Simple corner brackets effect could be done with SVG too */ }}>
                  <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                      <rect x="10%" y="10%" width="80%" height="80%" fill="none" stroke="rgba(99, 102, 241, 0.5)" strokeWidth="2" strokeDasharray="20 400" strokeDashoffset="10" rx="16"/>
                  </svg>
              </div>
            </div>
          )}
        </div>

        <p className="text-sm text-gray-400 mb-6">
          {status === 'scanning' ? 'Point your camera at the BeamDrop QR code to join.' : ''}
        </p>

        <button
          onClick={() => navigate('/')}
          className="btn-secondary w-full"
        >
          Cancel
        </button>
      </div>
    </motion.div>
  );
}
