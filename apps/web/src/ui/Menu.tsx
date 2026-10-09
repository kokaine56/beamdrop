import React, { useState, useRef, useEffect } from 'react';
import { clsx } from 'clsx';

export interface MenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string;
  destructive?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface MenuProps {
  trigger: React.ReactNode;
  items: (MenuItem | 'divider')[];
  align?: 'left' | 'right';
  className?: string;
}

export const Menu: React.FC<MenuProps> = ({
  trigger,
  items,
  align = 'right',
  className,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };

    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block text-left select-none">
      <div onClick={() => setOpen((prev) => !prev)} className="inline-flex cursor-pointer">
        {trigger}
      </div>

      {open && (
        <>
          {/* Backdrop dismisser for mobile touch ergonomics */}
          <div
            className="fixed inset-0 z-40 bg-transparent"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          <div
            role="menu"
            className={clsx(
              'absolute mt-2 min-w-[210px] p-1.5 bg-[var(--surface)] border border-[var(--border-hover)] rounded-[16px] shadow-[0_16px_40px_rgba(0,0,0,0.6)] z-50 animate-in fade-in zoom-in-95 duration-150 focus:outline-none flex flex-col space-y-0.5',
              align === 'right' ? 'right-0' : 'left-0',
              className
            )}
          >
            {items.map((item, index) => {
              if (item === 'divider') {
                return (
                  <div
                    key={`div-${index}`}
                    className="my-1.5 mx-1 border-t border-[var(--border)]"
                    role="separator"
                  />
                );
              }

              return (
                <button
                  key={item.id}
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    if (!item.disabled) {
                      setOpen(false);
                      item.onClick();
                    }
                  }}
                  className={clsx(
                    'w-full flex items-center justify-between px-3.5 py-2.5 text-[13.5px] font-medium text-left transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed select-none rounded-[10px] group focus:outline-none',
                    item.destructive
                      ? 'text-[var(--danger)] hover:bg-[var(--danger)]/10'
                      : 'text-[var(--text)] hover:bg-[var(--surface-2)]'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.icon && (
                      <span
                        className={clsx(
                          'shrink-0 text-[16px]',
                          item.destructive ? 'text-[var(--danger)]' : 'text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors'
                        )}
                      >
                        {item.icon}
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.badge && (
                    <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-[5px] bg-[var(--surface-2)] text-[var(--text-muted)] border border-[var(--border)] shrink-0 ml-2">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
