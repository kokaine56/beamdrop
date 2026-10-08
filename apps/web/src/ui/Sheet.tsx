import React, { useEffect, useRef } from 'react';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  position?: 'bottom' | 'right';
  children: React.ReactNode;
  className?: string;
}

export const Sheet: React.FC<SheetProps> = ({
  open,
  onClose,
  title,
  description,
  position = 'bottom',
  children,
  className,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };

    if (open) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    } else {
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? 'sheet-title' : undefined}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-200"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Sheet Content Container */}
      {position === 'bottom' ? (
        <div className="relative mt-auto w-full max-h-[85dvh] flex flex-col bg-[var(--surface)] border-t border-[var(--border)] rounded-t-[var(--r-lg)] shadow-2xl z-10 animate-in slide-in-from-bottom duration-200 overflow-hidden">
          {/* Grab handle for touch ergonomics */}
          <div className="w-full flex justify-center pt-3 pb-1 cursor-grab" onClick={onClose}>
            <div className="w-10 h-1 bg-[var(--border-hover)] rounded-full" />
          </div>

          {/* Header */}
          {(title || description) && (
            <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--border)] shrink-0">
              <div>
                {title && (
                  <h2 id="sheet-title" className="text-[17px] font-semibold text-[var(--text)]">
                    {title}
                  </h2>
                )}
                {description && (
                  <p className="text-[13px] text-[var(--text-muted)] mt-0.5">{description}</p>
                )}
              </div>
              <IconButton variant="ghost" size="sm" aria-label="Close" onClick={onClose}>
                <X size={18} />
              </IconButton>
            </div>
          )}

          {/* Body */}
          <div
            ref={sheetRef}
            className={clsx('overflow-y-auto px-5 py-4 pb-safe space-y-4', className)}
          >
            {children}
          </div>
        </div>
      ) : (
        <div className="relative ml-auto h-full w-full max-w-[420px] flex flex-col bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl z-10 animate-in slide-in-from-right duration-200 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)] shrink-0">
            <div>
              {title && (
                <h2 id="sheet-title" className="text-[18px] font-semibold text-[var(--text)]">
                  {title}
                </h2>
              )}
              {description && (
                <p className="text-[13px] text-[var(--text-muted)] mt-0.5">{description}</p>
              )}
            </div>
            <IconButton variant="ghost" size="sm" aria-label="Close" onClick={onClose}>
              <X size={18} />
            </IconButton>
          </div>

          {/* Body */}
          <div
            ref={sheetRef}
            className={clsx('overflow-y-auto p-6 space-y-4 flex-1 pb-safe', className)}
          >
            {children}
          </div>
        </div>
      )}
    </div>
  );
};
