import { Outlet } from 'react-router-dom';
import { useEffect } from 'react';

export function Layout() {
  useEffect(() => {
    // Ping /healthz to wake up signaling if sleeping
    const signalingUrl = import.meta.env.VITE_SIGNALING_URL || '';
    fetch(`${signalingUrl}/healthz`).catch(() => {});

    // Sync theme on initial load
    const savedSettings = localStorage.getItem('beamdrop_settings');
    if (savedSettings) {
      try {
        const parsed = JSON.parse(savedSettings);
        if (parsed.theme && parsed.theme !== 'system') {
          document.documentElement.setAttribute('data-theme', parsed.theme);
        } else {
          const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
          document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
        }
      } catch {
        // ignore
      }
    }
  }, []);

  return (
    <div className="relative min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[var(--bg)] text-[var(--text)] font-sans antialiased selection:bg-[var(--accent)] selection:text-[var(--accent-fg)]">
      <Outlet />
    </div>
  );
}
