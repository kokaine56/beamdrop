import { Outlet } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useEffect } from 'react';
import { DiagnosticsPanel } from './DiagnosticsPanel';

export function Layout() {
  useEffect(() => {
    // Ping /healthz to wake up Render if it's sleeping
    const signalingUrl = import.meta.env.VITE_SIGNALING_URL || '';
    fetch(`${signalingUrl}/healthz`).catch(() => {});
  }, []);

  return (
    <div className="relative min-h-screen w-full overflow-hidden" style={{ background: '#07080C' }}>
      {/* Ambient gradient orbs */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <div
          className="absolute -top-40 -left-40 h-[500px] w-[500px] rounded-full opacity-20 blur-[120px]"
          style={{ background: 'radial-gradient(circle, #6366F1 0%, transparent 70%)' }}
        />
        <div
          className="absolute -bottom-40 -right-40 h-[400px] w-[400px] rounded-full opacity-15 blur-[100px]"
          style={{ background: 'radial-gradient(circle, #818CF8 0%, transparent 70%)' }}
        />
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[600px] w-[600px] rounded-full opacity-5 blur-[150px]"
          style={{ background: 'radial-gradient(circle, #A5B4FC 0%, transparent 70%)' }}
        />
      </div>

      {/* Noise texture overlay */}
      <div className="noise-overlay" />

      {/* Main content */}
      <div className="relative z-10 flex h-screen flex-col">
        {/* Header */}
        <header className="flex items-center justify-between px-6 py-4">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-3 min-w-0"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: 'linear-gradient(135deg, #6366F1, #4F46E5)' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2L4 7V17L12 22L20 17V7L12 2Z" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M12 8V16" stroke="white" strokeWidth="2" strokeLinecap="round"/>
                <path d="M8 12H16" stroke="white" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </div>
            <span className="text-lg font-semibold tracking-tight truncate" style={{ color: '#F1F2F4' }}>
              BeamDrop
            </span>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-2 shrink-0 ml-2"
          >
            <span className="text-xs font-mono" style={{ color: '#5C5F6A' }}>
              v1.0
            </span>
          </motion.div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto">
          <AnimatePresence mode="wait">
            <Outlet />
          </AnimatePresence>
        </main>
      </div>
      <DiagnosticsPanel />
    </div>
  );
}
