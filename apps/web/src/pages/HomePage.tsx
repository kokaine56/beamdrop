import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAppStore } from '../stores/app-store';
import { signalingClient } from '../core/signaling';
import { QRCodeDisplay } from '../components/QRCodeDisplay';
import { ApprovalModal } from '../components/ApprovalModal';

export function HomePage() {
  const navigate = useNavigate();
  const [isCreating, setIsCreating] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [showApproval, setShowApproval] = useState(false);
  const [guestName, setGuestName] = useState('');
  const store = useAppStore();
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (unsubRef.current) {
        unsubRef.current();
        unsubRef.current = null;
      }
    };
  }, []);

  const handleCreateSession = useCallback(async () => {
    setIsCreating(true);
    store.setError(null);

    try {
      const result = await signalingClient.createSession(store.localDevice.name);
      store.setSession(result.sessionId, '', signalingClient.secretBase64 ?? '', result.iceServers);
      store.setRole('host');
      store.setQrUrl(result.qrUrl);
      setQrUrl(result.qrUrl);

      // Connect WebSocket as host
      signalingClient.connectAsHost(result.sessionId, result.hostToken);

      // Listen for guest requests
      unsubRef.current = signalingClient.on((event) => {
        if (event.type === 'guest_request') {
          const data = event.data as { guestDeviceName: string };
          setGuestName(data.guestDeviceName);
          setShowApproval(true);
          store.setRemoteDevice({ name: data.guestDeviceName, capabilities: [] });
          store.setSessionState('claimed');
        } else if (event.type === 'signal') {
          // Navigate to session once signals start flowing
          navigate('/session');
        }
      });
    } catch (err) {
      store.setError((err as Error).message);
    } finally {
      setIsCreating(false);
    }
  }, [store, navigate]);

  const handleApprove = useCallback(() => {
    signalingClient.approve();
    store.setSessionState('approved');
    setShowApproval(false);
    navigate('/session');
  }, [store, navigate]);

  const handleDeny = useCallback(() => {
    signalingClient.deny();
    store.setSessionState('denied');
    setShowApproval(false);
    setQrUrl(null);
  }, [store]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
      className="flex flex-col items-center justify-center px-6 py-12"
      style={{ minHeight: 'calc(100vh - 80px)' }}
    >
      {!qrUrl ? (
        /* ─── Landing State ─────────────────────────────────────────────── */
        <div className="flex flex-col items-center text-center max-w-lg">
          {/* Hero Icon */}
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.1, duration: 0.5 }}
            className="mb-8 relative"
          >
            <div className="w-24 h-24 rounded-3xl flex items-center justify-center glow-accent" style={{ background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.15), rgba(79, 70, 229, 0.15))', border: '1px solid rgba(99, 102, 241, 0.2)' }}>
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2L4 7V17L12 22L20 17V7L12 2Z" stroke="#818CF8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M12 8V16" stroke="#818CF8" strokeWidth="1.5" strokeLinecap="round"/>
                <path d="M9 11L12 8L15 11" stroke="#818CF8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="12" cy="16" r="1" fill="#818CF8"/>
              </svg>
            </div>
            <div className="absolute -inset-4 rounded-3xl animate-pulse-glow opacity-30" style={{ background: 'radial-gradient(circle, rgba(99, 102, 241, 0.3), transparent)' }} />
          </motion.div>

          {/* Title */}
          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-4xl font-bold mb-3 tracking-tight"
            style={{ color: '#F1F2F4' }}
          >
            Beam it over
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="text-base mb-10 max-w-md leading-relaxed"
            style={{ color: '#8B8F9A' }}
          >
            Drop files between devices instantly. No sign-up, no installs.
            Scan the QR code and start transferring.
          </motion.p>

          {/* Create Session Button */}
          <div className="flex flex-col sm:flex-row gap-4 w-full justify-center">
            <motion.button
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
              whileHover={{ scale: 1.02, y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={handleCreateSession}
              disabled={isCreating}
              className="btn-primary text-base px-10 py-4 rounded-xl flex items-center justify-center gap-3 disabled:opacity-50 flex-1 sm:flex-none"
              id="btn-create-session"
            >
              {isCreating ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="3" y="3" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="2"/>
                    <rect x="14" y="3" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="2"/>
                    <rect x="3" y="14" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="2"/>
                    <rect x="14" y="14" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="2"/>
                  </svg>
                  Generate QR
                </>
              )}
            </motion.button>
            <motion.button
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 }}
              whileHover={{ scale: 1.02, y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate('/scan')}
              className="btn-secondary text-base px-10 py-4 rounded-xl flex items-center justify-center gap-3 flex-1 sm:flex-none"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M4 8V6C4 4.89543 4.89543 4 6 4H8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M4 16V18C4 19.1046 4.89543 20 6 20H8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M20 8V6C20 4.89543 19.1046 4 18 4H16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M20 16V18C20 19.1046 19.1046 20 18 20H16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M7 12H17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              Scan QR
            </motion.button>
          </div>

          {/* Feature pills */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.6 }}
            className="flex flex-wrap justify-center gap-3 mt-10"
          >
            {['End-to-end encrypted', 'Any file type', 'No size limits', 'P2P direct'].map((feature) => (
              <span
                key={feature}
                className="text-xs font-medium px-3 py-1.5 rounded-full"
                style={{
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.06)',
                  color: '#8B8F9A',
                }}
              >
                {feature}
              </span>
            ))}
          </motion.div>

          {/* Error display */}
          {store.error && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-6 p-4 rounded-xl text-sm"
              style={{
                background: 'rgba(248, 113, 113, 0.08)',
                border: '1px solid rgba(248, 113, 113, 0.2)',
                color: '#F87171',
              }}
            >
              {store.error}
            </motion.div>
          )}
        </div>
      ) : (
        /* ─── QR Display State ──────────────────────────────────────────── */
        <QRCodeDisplay url={qrUrl} />
      )}

      {/* Approval Modal */}
      {showApproval && (
        <ApprovalModal
          guestName={guestName}
          onApprove={handleApprove}
          onDeny={handleDeny}
        />
      )}
    </motion.div>
  );
}
