import React, { useState, useEffect } from 'react';
import { Sheet, Dialog, Button, DeviceIcon } from '../../ui';
import { useAppStore } from '../../stores/app-store';
import { Check, X, Shield, ChevronDown, ChevronUp } from 'lucide-react';

export interface ApprovalModalProps {
  open: boolean;
  guestName: string;
  onApprove: () => void;
  onDeny: () => void;
}

export const ApprovalModal: React.FC<ApprovalModalProps> = ({
  open,
  guestName,
  onApprove,
  onDeny,
}) => {
  const [isMobile, setIsMobile] = useState(false);
  const [showSecurityCode, setShowSecurityCode] = useState(false);
  const store = useAppStore();

  useEffect(() => {
    const checkWidth = () => {
      setIsMobile(window.innerWidth < 640);
    };
    checkWidth();
    window.addEventListener('resize', checkWidth);
    return () => window.removeEventListener('resize', checkWidth);
  }, []);

  // Trap Escape to Deny
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onDeny();
      }
    };
    if (open) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onDeny]);

  if (!open) return null;

  // Generate deterministic 4-digit verification code from session ID / secret
  const deriveSecurityCode = () => {
    const seed = store.sessionId || store.secret || 'beamdrop';
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) % 10000;
    }
    return String(Math.abs(hash)).padStart(4, '7');
  };

  const securityCode = deriveSecurityCode();

  const content = (
    <div className="space-y-5 text-center">
      {/* Device Icon and Title */}
      <div className="flex flex-col items-center">
        <div className="w-12 h-12 rounded-full bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)] flex items-center justify-center mb-3">
          <DeviceIcon name={guestName} size={24} />
        </div>

        <h3 className="text-[17px] font-semibold text-[var(--text)]">
          {guestName || 'Nearby Device'}
        </h3>
        <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
          wants to connect and transfer files
        </p>
      </div>

      {/* Security Code Collapsible */}
      <div className="border border-[var(--border)] rounded-[var(--r-md)] bg-[var(--surface-2)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSecurityCode((prev) => !prev)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer select-none"
        >
          <span className="flex items-center gap-1.5">
            <Shield size={13} className="text-[var(--success)]" /> Verify security code
          </span>
          {showSecurityCode ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {showSecurityCode && (
          <div className="px-4 pb-3.5 pt-1 text-center space-y-1.5 border-t border-[var(--border)]">
            <div className="text-[20px] font-mono tracking-widest font-semibold text-[var(--text)] tabular-nums">
              {securityCode}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-tight">
              Compare this code with the screen of your other device.
            </p>
          </div>
        )}
      </div>

      {/* Primary Row Action Buttons */}
      <div className="grid grid-cols-2 gap-3 pt-1">
        <Button
          variant="secondary"
          size="md"
          icon={<X size={15} />}
          onClick={onDeny}
          fullWidth
        >
          Deny
        </Button>
        <Button
          variant="primary"
          size="md"
          id="btn-approve-connection"
          icon={<Check size={15} />}
          onClick={onApprove}
          fullWidth
        >
          Approve
        </Button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <Sheet
        open={open}
        onClose={onDeny}
        title="Incoming Connection"
        position="bottom"
      >
        {content}
      </Sheet>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onDeny}
      title="Incoming Connection"
      maxWidth="sm"
    >
      {content}
    </Dialog>
  );
};
