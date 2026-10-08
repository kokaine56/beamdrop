import React, { createContext, useContext, useState, useCallback } from 'react';
import { clsx } from 'clsx';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  type?: ToastType;
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface ToastContextType {
  toast: (item: Omit<ToastItem, 'id'>) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    ({ message, type = 'info', duration = 6000, action }: Omit<ToastItem, 'id'>) => {
      const id = Math.random().toString(36).substring(2, 9);
      const newToast: ToastItem = { id, message, type, duration, action };

      setToasts((prev) => [...prev.slice(-2), newToast]); // max 3 stacked

      if (duration > 0 && !action) {
        setTimeout(() => {
          dismiss(id);
        }, duration);
      }

      return id;
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ toast, dismiss }}>
      {children}
      {/* Toast viewport: bottom-center, floating above mobile composer dock */}
      <div
        className="fixed bottom-16 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none w-full max-w-sm px-4"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={clsx(
              'pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 w-full bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] rounded-[var(--r-md)] shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-150',
              t.type === 'error' && 'border-[var(--danger)]/40',
              t.type === 'success' && 'border-[var(--success)]/40'
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {t.type === 'success' && (
                <CheckCircle2 size={16} className="text-[var(--success)] shrink-0" />
              )}
              {t.type === 'warning' && (
                <AlertTriangle size={16} className="text-[var(--warning)] shrink-0" />
              )}
              {t.type === 'error' && (
                <AlertCircle size={16} className="text-[var(--danger)] shrink-0" />
              )}
              {t.type === 'info' && (
                <Info size={16} className="text-[var(--accent)] shrink-0" />
              )}
              <span className="text-[13px] font-medium leading-tight truncate">{t.message}</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    t.action?.onClick();
                    dismiss(t.id);
                  }}
                  className="text-[12px] font-semibold text-[var(--accent)] hover:underline px-1 cursor-pointer"
                >
                  {t.action.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss toast"
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-0.5 rounded cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
