import { motion } from 'framer-motion';

interface ApprovalModalProps {
  guestName: string;
  onApprove: () => void;
  onDeny: () => void;
}

export function ApprovalModal({ guestName, onApprove, onDeny }: ApprovalModalProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center px-6"
      style={{ background: 'rgba(7, 8, 12, 0.85)', backdropFilter: 'blur(8px)' }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
        className="glass-card-static p-8 max-w-sm w-full text-center"
      >
        {/* Device icon */}
        <div
          className="w-16 h-16 rounded-2xl mx-auto mb-5 flex items-center justify-center"
          style={{
            background: 'rgba(99, 102, 241, 0.1)',
            border: '1px solid rgba(99, 102, 241, 0.2)',
          }}
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="5" y="2" width="14" height="20" rx="2" stroke="#818CF8" strokeWidth="1.5"/>
            <circle cx="12" cy="18" r="1" fill="#818CF8"/>
          </svg>
        </div>

        <h3 className="text-lg font-semibold mb-2" style={{ color: '#F1F2F4' }}>
          Connection request
        </h3>
        <p className="text-sm mb-6" style={{ color: '#8B8F9A' }}>
          <strong style={{ color: '#F1F2F4' }}>{guestName}</strong> wants to connect to your device
        </p>

        {/* Action buttons */}
        <div className="flex gap-3">
          <button
            onClick={onDeny}
            className="btn-danger flex-1 py-3 text-sm"
            id="btn-deny-guest"
          >
            Deny
          </button>
          <button
            onClick={onApprove}
            className="btn-primary flex-1 py-3 text-sm"
            id="btn-approve-guest"
          >
            Approve
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
