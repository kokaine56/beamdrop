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
    <div ref={containerRef} className="relative inline-block text-left">
      <div onClick={() => setOpen((prev) => !prev)} className="inline-flex">
        {trigger}
      </div>

      {open && (
        <div
          role="menu"
          className={clsx(
            'absolute mt-2 min-w-[200px] py-1 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--r-md)] shadow-xl z-50 animate-in fade-in zoom-in-95 duration-150 focus:outline-none',
            align === 'right' ? 'right-0' : 'left-0',
            className
          )}
        >
          {items.map((item, index) => {
            if (item === 'divider') {
              return (
                <div
                  key={`div-${index}`}
                  className="my-1 border-t border-[var(--border)]"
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
                  'w-full flex items-center justify-between px-3.5 py-2 text-[13px] text-left transition-colors duration-100 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed select-none',
                  item.destructive
                    ? 'text-[var(--danger)] hover:bg-[var(--danger)]/10'
                    : 'text-[var(--text)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
                )}
              >
                <div className="flex items-center gap-2.5">
                  {item.icon && (
                    <span
                      className={clsx(
                        'shrink-0 text-[16px]',
                        item.destructive ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'
                      )}
                    >
                      {item.icon}
                    </span>
                  )}
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="text-[11px] font-mono text-[var(--text-muted)] ml-3">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
