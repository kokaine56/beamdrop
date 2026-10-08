import { useState, useEffect } from 'react';
import { useAppStore } from '../../stores/app-store';
import { sessionOrchestrator } from '../../core/session';
import { transferEngine } from '../../core/transfer';
import { AppHeader } from './AppHeader';
import { DesktopSidebar } from './DesktopSidebar';
import { StartPairScreen } from '../screens/StartPairScreen';
import { TimelineView } from '../timeline/TimelineView';
import { ComposerDock } from '../composer/ComposerDock';
import { DragOverlay } from '../transfer/DragOverlay';
import { ApprovalModal } from '../modals/ApprovalModal';
import { SettingsSheet } from '../settings/SettingsSheet';
import { FullPageState } from '../screens/FullPageState';
import { Button } from '../../ui';

export function AppShell() {
  const store = useAppStore();

  const [showSettings, setShowSettings] = useState(false);
  const [showApproval, setShowApproval] = useState(false);
  const [guestName, setGuestName] = useState('');

  // Watch for incoming guest claims to trigger Approval Modal (S3)
  useEffect(() => {
    if (store.sessionState === 'claimed' && store.remoteDevice?.name) {
      setGuestName(store.remoteDevice.name);
      setShowApproval(true);
    } else if (store.sessionState === 'approved' || store.isConnected) {
      setShowApproval(false);
    }
  }, [store.sessionState, store.remoteDevice?.name, store.isConnected]);

  const handleApproveGuest = () => {
    sessionOrchestrator.approveGuest();
    setShowApproval(false);
  };

  const handleDenyGuest = () => {
    sessionOrchestrator.denyGuest();
    setShowApproval(false);
  };

  const handleDropFiles = async (files: FileList | File[]) => {
    await transferEngine.sendFiles(files);
  };

  const isConnected = store.isConnected;
  const peerName = store.remoteDevice?.name || 'Device';

  // Check if session has failed fatally or expired without possibility of retry
  const isExpired = store.sessionState === 'expired';
  const isFailed = store.sessionState === 'denied';

  return (
    <div className="min-h-[100dvh] h-[100dvh] w-full max-w-full flex flex-col bg-[var(--bg)] text-[var(--text)] overflow-hidden font-sans">
      {/* 1. App Header (56px fixed sticky) */}
      <AppHeader onOpenSettings={() => setShowSettings(true)} />

      {/* 2. Main Content Area */}
      {isExpired ? (
        <FullPageState
          kind="session_expired"
          onPrimaryAction={() => {
            sessionOrchestrator.disconnect();
            if (store.role === 'guest') {
              window.location.href = '/';
            } else {
              sessionOrchestrator.startAsHost();
            }
          }}
        />
      ) : isFailed ? (
        <FullPageState
          kind="connection_failed"
          errorMessage={store.error || undefined}
          onPrimaryAction={() => {
            sessionOrchestrator.disconnect();
            if (store.role === 'guest') {
              window.location.href = '/';
            } else {
              sessionOrchestrator.startAsHost();
            }
          }}
        />
      ) : isConnected ? (
        /* S4: Connected Workspace */
        <div className="flex-1 min-h-0 w-full flex flex-row overflow-hidden relative">
          {/* Desktop Left Sidebar (hidden on tablet and mobile) */}
          <div className="hidden lg:flex shrink-0 h-full">
            <DesktopSidebar />
          </div>

          {/* Main Workspace Pane: Timeline + Pinned Composer Dock */}
          <main className="flex-1 flex flex-col min-h-0 min-w-0 h-full overflow-hidden relative">
            <TimelineView peerName={peerName} />
            <ComposerDock peerName={peerName} isConnected={isConnected} />
          </main>

          {/* Full-window Drag & Drop Overlay */}
          <DragOverlay peerName={peerName} onDropFiles={handleDropFiles} />
        </div>
      ) : store.role === 'guest' ? (
        /* Guest connecting / standby */
        <main className="flex-1 flex flex-col items-center justify-center min-h-0 p-6 select-none">
          <div className="w-full max-w-sm p-6 rounded-[var(--r-lg)] bg-[var(--surface)] border border-[var(--border)] shadow-xl text-center space-y-4">
            <div className="w-10 h-10 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin mx-auto" />
            <div className="space-y-1">
              <h2 className="text-[16px] font-semibold text-[var(--text)]">Connecting to session…</h2>
              <p className="text-[12px] text-[var(--text-muted)]">Please wait while the direct link is established.</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                sessionOrchestrator.disconnect();
                window.location.href = '/';
              }}
            >
              Cancel
            </Button>
          </div>
        </main>
      ) : (
        /* S1: Host Start / Pairing Screen */
        <main className="flex-1 flex flex-col min-h-0 overflow-y-auto">
          <StartPairScreen />
        </main>
      )}

      {/* S3: Host Approval Sheet / Modal */}
      <ApprovalModal
        open={showApproval}
        guestName={guestName}
        onApprove={handleApproveGuest}
        onDeny={handleDenyGuest}
      />

      {/* S5: Settings Sheet / Drawer */}
      <SettingsSheet open={showSettings} onClose={() => setShowSettings(false)} />
    </div>
  );
}
