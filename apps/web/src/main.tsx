import { StrictMode, Component, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import './index.css';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { JoinPage } from './pages/JoinPage';
import { SessionPage } from './pages/SessionPage';
import { ScanPage } from './pages/ScanPage';
import { UiGalleryPage } from './pages/UiGalleryPage';
import { ToastProvider } from './ui/Toast';
import { useAppStore } from './stores/app-store';
import { useTimelineStore } from './stores/timeline-store';
import { transferEngine } from './core/transfer';
import { DebugOverlay } from './components/debug/DebugOverlay';

if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as any).__appStore = useAppStore;
  (window as any).__timelineStore = useTimelineStore;
  (window as any).__transferEngine = transferEngine;
  // Dev/test hooks for the automated benchmark harness (scripts/bench.mjs)
  import('./core/session').then((m) => {
    (window as any).__session = m.sessionOrchestrator;
  });
  import('./core/webrtc').then((m) => {
    (window as any).__webrtc = m.webrtcManager;
  });
}

const isDebugMode =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('debug') === '1';

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: any) {
    console.error('AppErrorBoundary caught an error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex flex-col items-center justify-center min-h-[100dvh] px-6 text-center bg-[var(--bg)] text-[var(--text)]"
        >
          <div className="w-16 h-16 rounded-full flex items-center justify-center mb-6 bg-[var(--danger)]/10 border border-[var(--danger)]/20">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 9V13" stroke="var(--danger)" strokeWidth="2" strokeLinecap="round" />
              <circle cx="12" cy="16" r="1" fill="var(--danger)" stroke="var(--danger)" />
              <path
                d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                stroke="var(--danger)"
                strokeWidth="2"
              />
            </svg>
          </div>
          <h1 className="text-2xl font-bold mb-4">Something went wrong</h1>
          <p className="text-sm mb-8 max-w-md text-[var(--text-muted)]">
            BeamDrop encountered an unexpected error.
          </p>
          <div className="flex gap-4">
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-[var(--r-md)] bg-[var(--accent)] text-[var(--accent-fg)] font-medium text-sm cursor-pointer"
            >
              Try Again
            </button>
            <button
              onClick={() => (window.location.href = '/')}
              className="px-5 py-2.5 rounded-[var(--r-md)] bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] font-medium text-sm cursor-pointer"
            >
              Go Home
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/scan" element={<ScanPage />} />
              <Route path="/j/:sessionId" element={<JoinPage />} />
              <Route path="/session" element={<SessionPage />} />
              <Route path="/__ui" element={<UiGalleryPage />} />
            </Route>
          </Routes>
          {isDebugMode && <DebugOverlay />}
        </BrowserRouter>
      </ToastProvider>
    </AppErrorBoundary>
  </StrictMode>
);
