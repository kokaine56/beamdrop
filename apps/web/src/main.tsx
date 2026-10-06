import { StrictMode, Component, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import './index.css';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { JoinPage } from './pages/JoinPage';
import { SessionPage } from './pages/SessionPage';
import { ScanPage } from './pages/ScanPage';

class AppErrorBoundary extends Component<{children: ReactNode}, {hasError: boolean, error: Error | null}> {
  constructor(props: {children: ReactNode}) {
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
        <div className="flex flex-col items-center justify-center min-h-screen px-6 text-center" style={{ background: '#07080C', color: '#F1F2F4' }}>
          <div className="w-16 h-16 rounded-full flex items-center justify-center mb-6" style={{ background: 'rgba(248, 113, 113, 0.1)', border: '1px solid rgba(248, 113, 113, 0.2)' }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 9V13" stroke="#F87171" strokeWidth="2" strokeLinecap="round"/>
              <circle cx="12" cy="16" r="1" fill="#F87171" stroke="#F87171"/>
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="#F87171" strokeWidth="2"/>
            </svg>
          </div>
          <h1 className="text-2xl font-bold mb-4">Something went wrong</h1>
          <p className="text-sm mb-8 max-w-md" style={{ color: '#8B8F9A' }}>
            BeamDrop couldn't open this pairing session.
          </p>
          <div className="flex gap-4">
            <button onClick={() => window.location.reload()} className="btn-primary px-6 py-3 rounded-lg">Try Again</button>
            <button onClick={() => window.location.href = '/'} className="btn-secondary px-6 py-3 rounded-lg">Go Home</button>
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
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/scan" element={<ScanPage />} />
            <Route path="/j/:sessionId" element={<JoinPage />} />
            <Route path="/session" element={<SessionPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppErrorBoundary>
  </StrictMode>
);
