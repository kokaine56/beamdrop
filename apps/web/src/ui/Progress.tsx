import React from 'react';
import { clsx } from 'clsx';

export type ProgressVariant = 'accent' | 'success' | 'warning' | 'danger';

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number; // 0 to 100
  indeterminate?: boolean;
  variant?: ProgressVariant;
  size?: 'sm' | 'md' | 'lg';
}

export const Progress: React.FC<ProgressProps> = ({
  value = 0,
  indeterminate = false,
  variant = 'accent',
  size = 'md',
  className,
  ...props
}) => {
  const clampedValue = Math.min(100, Math.max(0, value));

  const sizeStyles = {
    sm: 'h-1',
    md: 'h-1.5',
    lg: 'h-2.5',
  };

  const variantStyles: Record<ProgressVariant, string> = {
    accent: 'bg-[var(--accent)]',
    success: 'bg-[var(--success)]',
    warning: 'bg-[var(--warning)]',
    danger: 'bg-[var(--danger)]',
  };

  return (
    <div
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : Math.round(clampedValue)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={clsx(
        'w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-[var(--r-pill)] overflow-hidden shrink-0',
        sizeStyles[size],
        className
      )}
      {...props}
    >
      {indeterminate ? (
        <div
          className={clsx(
            'h-full w-1/3 rounded-[var(--r-pill)] animate-pulse',
            variantStyles[variant]
          )}
          style={{
            animation: 'indeterminate-slide 1.5s infinite ease-in-out',
          }}
        />
      ) : (
        <div
          className={clsx('h-full rounded-[var(--r-pill)]', variantStyles[variant])}
          style={{
            width: `${clampedValue}%`,
            transition: 'width 200ms linear',
          }}
        />
      )}
    </div>
  );
};
