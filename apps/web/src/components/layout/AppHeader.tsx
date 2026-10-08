import React, { useState } from 'react';
import { ArrowUpDown, MoreVertical, Plus, Settings, Sun, Moon, Info, LogOut } from 'lucide-react';
import { ConnectionPill } from './ConnectionPill';
import { Menu, Dialog, Button } from '../../ui';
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

  const handleNewSession = async () => {
    sessionOrchestrator.disconnect();
    navigate('/');
    await sessionOrchestrator.startAsHost();
  };

  const handleEndSession = () => {
    sessionOrchestrator.disconnect();
    navigate('/');
  };

  const handleSetTheme = (theme: 'system' | 'light' | 'dark') => {
    store.updateSettings({ theme });
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-40 h-[56px] w-full bg-[var(--surface)] border-b border-[var(--border)] shrink-0 select-none">
        <div className="h-full w-full max-w-[1200px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
          {/* Left: Logo mark + wordmark */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-6 h-6 rounded-[var(--r-sm)] bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)] flex items-center justify-center shrink-0">
              <ArrowUpDown size={14} strokeWidth={2.4} />
            </div>
            <span className="font-semibold text-[16px] tracking-tight text-[var(--text)] hidden min-[360px]:inline truncate">
              BeamDrop
            </span>
          </div>

          {/* Right: Connection Pill + Overflow Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <ConnectionPill />

            <Menu
              align="right"
              trigger={
                <button
                  type="button"
                  aria-label="Application menu"
                  className="w-9 h-9 min-w-[36px] min-h-[36px] sm:w-8 sm:h-8 rounded-[var(--r-md)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
                >
                  <MoreVertical size={18} />
                </button>
              }
              items={[
                {
                  id: 'new',
                  label: 'New session',
                  icon: <Plus size={15} />,
                  onClick: handleNewSession,
                },
                {
                  id: 'settings',
                  label: 'Settings',
                  icon: <Settings size={15} />,
                  onClick: () => onOpenSettings?.(),
                },
                {
                  id: 'theme-toggle',
                  label: `Theme: ${store.settings.theme === 'light' ? 'Light' : store.settings.theme === 'dark' ? 'Dark' : 'System'}`,
                  icon: store.settings.theme === 'light' ? <Sun size={15} /> : <Moon size={15} />,
                  onClick: () => {
                    const nextTheme =
                      store.settings.theme === 'dark'
                        ? 'light'
                        : store.settings.theme === 'light'
                        ? 'system'
                        : 'dark';
                    handleSetTheme(nextTheme);
                  },
                },
                {
                  id: 'about',
                  label: 'About',
                  icon: <Info size={15} />,
                  onClick: () => setShowAbout(true),
                },
                'divider',
                {
                  id: 'end',
                  label: 'End session',
                  destructive: true,
                  icon: <LogOut size={15} />,
                  onClick: handleEndSession,
                },
              ]}
            />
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
