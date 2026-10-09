import React, { useState, useRef, useEffect } from 'react';
import {
  Menu as MenuIcon,
  Plus,
  Settings,
  Sun,
  Moon,
  Info,
  LogOut,
  Zap,
} from 'lucide-react';
import { ConnectionPill } from './ConnectionPill';
import { Dialog, Button } from '../../ui';
import { sessionOrchestrator } from '../../core/session';
import { useAppStore } from '../../stores/app-store';
import { useNavigate } from 'react-router-dom';

export interface AppHeaderProps {
  onOpenSettings?: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({ onOpenSettings }) => {
  const store = useAppStore();
  const navigate = useNavigate();
  const [showAbout, setShowAbout] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const isSecure = typeof window !== 'undefined' && Boolean(window.isSecureContext);

  // Close menu on click outside or Escape key
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
      }
    };

    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleNewSession = async () => {
    setMenuOpen(false);
    sessionOrchestrator.disconnect();
    navigate('/');
    await sessionOrchestrator.startAsHost();
  };

  const handleEndSession = () => {
    setMenuOpen(false);
    sessionOrchestrator.disconnect();
    navigate('/');
  };

  const isDark =
    store.settings.theme === 'dark' ||
    (store.settings.theme !== 'light' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const handleToggleTheme = () => {
    const nextTheme = isDark ? 'light' : 'dark';
    store.updateSettings({ theme: nextTheme });
    document.documentElement.setAttribute('data-theme', nextTheme);
  };

  return (
    <>
      {/* 
        Glassmorphic Header:
        - Frosted glassmorphism background (backdrop-blur-md, bg-[var(--bg)]/80)
        - Clean natural left margin for icon & brand mark
        - Right-side unboxed 3-line hamburger menu
        - Refined vertical list-view menu overlay with balanced padding on all 4 sides:
            Settings, New session, Dark mode (with instant toggle switch), About, Beam drop, End session
      */}
      <header className="sticky top-0 z-40 h-[60px] w-full bg-[var(--bg)]/80 backdrop-blur-md border-b border-[var(--border)]/70 shrink-0 select-none shadow-xs transition-colors">
        <div
          className="h-full w-full max-w-7xl mx-auto flex items-center justify-between gap-4 box-border"
          style={{
            paddingLeft: 'max(16px, env(safe-area-inset-left))',
            paddingRight: 'max(16px, env(safe-area-inset-right))',
          }}
        >
          {/* Left: Spacious Icon + Bold Brand Name */}
          <div className="flex items-center gap-3 min-w-0">
            {/* Spacious BeamDrop glyph container */}
            <div
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-gradient-to-br from-[var(--surface-2)] to-[var(--surface)] border border-[var(--border)] shadow-xs flex items-center justify-center shrink-0 text-[var(--accent)] transition-transform hover:scale-105 cursor-pointer"
              title="BeamDrop Peer-to-Peer"
              onClick={() => navigate('/')}
            >
              {/* Custom BeamDrop Signal + Drop vector mark */}
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="text-[var(--accent)]"
              >
                {/* Outer signal wave arc */}
                <path
                  d="M4.5 5.5C8.642 1.358 15.358 1.358 19.5 5.5"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity="0.4"
                />
                {/* Inner signal wave arc */}
                <path
                  d="M7.5 8.5C9.985 6.015 14.015 6.015 16.5 8.5"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity="0.8"
                />
                {/* Core drop beam arrow */}
                <path
                  d="M12 11V18.5M12 18.5L8.5 15M12 18.5L15.5 15"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Target node dot */}
                <circle cx="12" cy="21.5" r="1.25" fill="currentColor" />
              </svg>
            </div>

            {/* Bold, clean wordmark */}
            <div
              className="flex flex-col select-none cursor-pointer"
              onClick={() => navigate('/')}
            >
              <span className="font-extrabold text-[17px] sm:text-[18px] tracking-tight text-[var(--text)] leading-none">
                Beam<span className="text-[var(--accent)]">Drop</span>
              </span>
            </div>
          </div>

          {/* Right: Connection Pill + Clean Unboxed 3-Line Menu */}
          <div className="flex items-center gap-3.5 sm:gap-4 shrink-0">
            <ConnectionPill />

            {/* Menu Trigger & Refined Vertical List-View Menu Overlay */}
            <div ref={menuContainerRef} className="relative inline-block text-left">
              {/* Unboxed 3-line website-style hamburger menu button */}
              <button
                type="button"
                aria-label="Application menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((prev) => !prev)}
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer flex items-center justify-center focus:outline-none active:scale-95"
              >
                <MenuIcon size={22} strokeWidth={2.2} />
              </button>

              {/* Refined Vertical List-View Menu Overlay */}
              {menuOpen && (
                <>
                  {/* Invisible backdrop dismisser for reliable tap-outside on touch & click devices */}
                  <div
                    className="fixed inset-0 z-40 bg-transparent"
                    onClick={() => setMenuOpen(false)}
                    aria-hidden="true"
                  />

                  <div
                    role="menu"
                    style={{
                      padding: '14px 16px',
                      gap: '4px',
                    }}
                    className="absolute top-[calc(100%+12px)] right-0 w-[240px] sm:w-[250px] bg-[var(--surface-overlay)] border border-[var(--border-overlay)] rounded-[18px] shadow-[var(--shadow-overlay)] z-50 animate-in fade-in zoom-in-95 duration-150 select-none box-border flex flex-col"
                  >
                    {/* 1. Settings */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSettings?.();
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13.5px] sm:text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer text-left group focus:outline-none"
                    >
                      <div className="w-5 h-5 flex items-center justify-center shrink-0">
                        <Settings
                          size={17}
                          strokeWidth={2}
                          className="text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors"
                        />
                      </div>
                      <span>Settings</span>
                    </button>

                    {/* 2. New session */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleNewSession}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13.5px] sm:text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer text-left group focus:outline-none"
                    >
                      <div className="w-5 h-5 flex items-center justify-center shrink-0">
                        <Plus
                          size={17}
                          strokeWidth={2}
                          className="text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors"
                        />
                      </div>
                      <span>New session</span>
                    </button>

                    {/* 3. Dark mode with neatly positioned toggle switch */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleToggleTheme}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13.5px] sm:text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer text-left group focus:outline-none"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-5 h-5 flex items-center justify-center shrink-0">
                          {isDark ? (
                            <Moon
                              size={17}
                              strokeWidth={2}
                              className="text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors"
                            />
                          ) : (
                            <Sun
                              size={17}
                              strokeWidth={2}
                              className="text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors"
                            />
                          )}
                        </div>
                        <span>Dark mode</span>
                      </div>

                      {/* Clean Light Mode / Dark Mode toggle switch */}
                      <div
                        role="switch"
                        aria-checked={isDark}
                        aria-label="Toggle dark mode"
                        className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors duration-200 ease-in-out focus:outline-none ${
                          isDark ? 'bg-[var(--accent)]' : 'bg-[var(--border-hover)]'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-3 w-3 rounded-full bg-white shadow-xs ring-0 transition-transform duration-200 ease-in-out ${
                            isDark ? 'translate-x-[17px]' : 'translate-x-[3px]'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 4. About */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowAbout(true);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13.5px] sm:text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer text-left group focus:outline-none"
                    >
                      <div className="w-5 h-5 flex items-center justify-center shrink-0">
                        <Info
                          size={17}
                          strokeWidth={2}
                          className="text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors"
                        />
                      </div>
                      <span>About</span>
                    </button>

                    {/* 5. Beam drop */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowAbout(true);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13.5px] sm:text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer text-left group focus:outline-none"
                    >
                      <div className="w-5 h-5 flex items-center justify-center shrink-0">
                        <Zap
                          size={17}
                          strokeWidth={2}
                          className="text-[var(--accent)] transition-colors"
                        />
                      </div>
                      <span>Beam drop</span>
                    </button>

                    {/* Subtle Divider */}
                    <div className="my-1 mx-1 border-t border-[var(--border)]" role="separator" />

                    {/* 6. End session */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleEndSession}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13.5px] sm:text-[14px] font-medium text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-colors cursor-pointer text-left group focus:outline-none"
                    >
                      <div className="w-5 h-5 flex items-center justify-center shrink-0">
                        <LogOut
                          size={17}
                          strokeWidth={2}
                          className="text-[var(--danger)] transition-colors"
                        />
                      </div>
                      <span>End session</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* About Modal */}
      <Dialog
        open={showAbout}
        onClose={() => setShowAbout(false)}
        title="About BeamDrop"
        description="Encrypted browser-to-browser direct transfer"
        maxWidth="sm"
      >
        <div className="space-y-4 text-[13px] text-[var(--text-muted)]">
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-[var(--r-md)] space-y-1.5">
            <div className="flex justify-between">
              <span>Version</span>
              <span className="font-mono text-[var(--text)] font-semibold">1.0.0 (Production)</span>
            </div>
            <div className="flex justify-between">
              <span>Protocol</span>
              <span className="font-mono text-[var(--text)]">WebRTC DataChannel + E2EE</span>
            </div>
            <div className="flex justify-between">
              <span>Context</span>
              <span
                className={`font-mono font-medium ${
                  isSecure ? 'text-[var(--success)]' : 'text-[var(--warning)]'
                }`}
              >
                {isSecure ? 'Secure Context (HTTPS)' : 'Non-secure Context (HTTP)'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>OPFS Storage</span>
              <span
                className={`font-mono ${
                  store.capabilities?.hasOpfs ?? isSecure
                    ? 'text-[var(--success)]'
                    : 'text-[var(--warning)]'
                }`}
              >
                {store.capabilities?.hasOpfs ?? isSecure
                  ? 'Available (Large Files Enabled)'
                  : 'Disabled (≤ 256 MB only)'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Signaling</span>
              <span className="text-[var(--text)]">Ephemeral WebSocket</span>
            </div>
          </div>

          <p className="leading-relaxed">
            BeamDrop transfers files, text, and media directly between devices on local networks and the web. No files are saved on central servers.
          </p>

          <Button variant="primary" fullWidth onClick={() => setShowAbout(false)}>
            Close
          </Button>
        </div>
      </Dialog>
    </>
  );
};
