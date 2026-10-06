import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAppStore } from '../stores/app-store';
import { sessionOrchestrator } from '../core/session';

export function JoinPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const store = useAppStore();
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'denied' | 'error'>('connecting');
  const mounted = useRef(false);

  useEffect(() => {
    if (mounted.current) return;
    mounted.current = true;

    if (!sessionId) {
      useAppStore.getState().setError('Invalid session link');
      setStatus('error');
      return;
    }

    // Extract secret from URL fragment
    const fragment = window.location.hash.slice(1);
    if (!fragment) {
      useAppStore.getState().setError('Missing session secret');
      setStatus('error');
      return;
    }

    // Immediately clean the address bar
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search
    );

    useAppStore.getState().setRole('guest');

    // Setup listeners before connecting
    const unsub = useAppStore.subscribe((state) => {
      if (state.sessionState === 'approved') {
        setStatus('waiting');
        navigate('/session');
      } else if (state.sessionState === 'denied') {
        setStatus('denied');
      } else if (state.error) {
        setStatus('error');
      }
    });

    const join = async () => {
      try {
        await sessionOrchestrator.joinSession(
          sessionId,
          fragment
        );
        setStatus('waiting');
      } catch (err) {
        // Error handled in store
        setStatus('error');
      }
    };

    join();

    return () => {
      unsub();
    };
  }, [sessionId, navigate]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col items-center justify-center px-6"
      style={{ minHeight: 'calc(100vh - 80px)' }}
    >
      <div className="glass-card-static p-10 text-center max-w-sm w-full">
        {status === 'connecting' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center gap-4"
          >
            <div className="relative w-16 h-16">
              <div
                className="absolute inset-0 rounded-full animate-spin"
                style={{
                  border: '3px solid rgba(99, 102, 241, 0.1)',
                  borderTopColor: '#6366F1',
                }}
              />
              <div className="absolute inset-2 rounded-full" style={{ background: 'rgba(99, 102, 241, 0.1)' }} />
            </div>
            <h2 className="text-xl font-semibold" style={{ color: '#F1F2F4' }}>
              Connecting...
            </h2>
            <p className="text-sm" style={{ color: '#8B8F9A' }}>
              Establishing secure connection
            </p>
          </motion.div>
        )}

        {status === 'waiting' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center gap-4"
          >
            <div className="w-16 h-16 rounded-full flex items-center justify-center" style={{ background: 'rgba(251, 191, 36, 0.1)', border: '1px solid rgba(251, 191, 36, 0.2)' }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" stroke="#FBBF24" strokeWidth="1.5"/>
                <path d="M12 8V12" stroke="#FBBF24" strokeWidth="1.5" strokeLinecap="round"/>
                <circle cx="12" cy="15" r="0.5" fill="#FBBF24" stroke="#FBBF24"/>
              </svg>
            </div>
            <h2 className="text-xl font-semibold" style={{ color: '#F1F2F4' }}>
              Waiting for approval
            </h2>
            <p className="text-sm" style={{ color: '#8B8F9A' }}>
              The host needs to approve your connection
            </p>
          </motion.div>
        )}

        {status === 'denied' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center gap-4"
          >
            <div className="w-16 h-16 rounded-full flex items-center justify-center" style={{ background: 'rgba(248, 113, 113, 0.1)', border: '1px solid rgba(248, 113, 113, 0.2)' }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" stroke="#F87171" strokeWidth="1.5"/>
                <path d="M15 9L9 15" stroke="#F87171" strokeWidth="1.5" strokeLinecap="round"/>
                <path d="M9 9L15 15" stroke="#F87171" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
            </div>
            <h2 className="text-xl font-semibold" style={{ color: '#F1F2F4' }}>
              Connection denied
            </h2>
            <p className="text-sm" style={{ color: '#8B8F9A' }}>
              {store.error ?? 'The host declined the connection'}
            </p>
            <button
              onClick={() => navigate('/')}
              className="btn-secondary mt-4"
            >
              Go back
            </button>
          </motion.div>
        )}

        {status === 'error' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center gap-4"
          >
            <div className="w-16 h-16 rounded-full flex items-center justify-center" style={{ background: 'rgba(248, 113, 113, 0.1)', border: '1px solid rgba(248, 113, 113, 0.2)' }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 9V13" stroke="#F87171" strokeWidth="1.5" strokeLinecap="round"/>
                <circle cx="12" cy="16" r="0.5" fill="#F87171" stroke="#F87171"/>
                <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="#F87171" strokeWidth="1.5"/>
              </svg>
            </div>
            <h2 className="text-xl font-semibold" style={{ color: '#F1F2F4' }}>
              Connection failed
            </h2>
            <p className="text-sm" style={{ color: '#8B8F9A' }}>
              {store.error ?? 'Something went wrong'}
            </p>
            <button
              onClick={() => navigate('/')}
              className="btn-secondary mt-4"
            >
              Go back
            </button>
          </motion.div>
        )}
      </div>
    </motion.div>
  );
}
