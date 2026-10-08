import React from 'react';
import { clsx } from 'clsx';

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {}

export const Kbd: React.FC<KbdProps> = ({ className, children, ...props }) => {
  return (
    <kbd
      className={clsx(
        'inline-flex items-center justify-center font-mono text-[11px] font-medium text-[var(--text-muted)] bg-[var(--surface-2)] border border-[var(--border)] rounded px-1.5 py-0.5 shadow-xs select-none',
        className
      )}
      {...props}
    >
      {children}
    </kbd>
  );
};
