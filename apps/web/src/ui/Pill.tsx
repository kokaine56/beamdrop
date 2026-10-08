import React from 'react';
import { clsx } from 'clsx';
import { Spinner } from './Spinner';

export type PillVariant = 'success' | 'warning' | 'danger' | 'muted' | 'accent' | 'default';

export interface PillProps extends React.HTMLAttributes<HTMLDivElement | HTMLButtonElement> {
  variant?: PillVariant;
  dot?: boolean;
  spinner?: boolean;
  pulse?: boolean;
  interactive?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}

export const Pill = React.forwardRef<any, PillProps>(
  (
    {
      variant = 'default',
      dot = true,
      spinner = false,
      pulse = false,
      interactive = false,
      onClick,
      className,
      children,
      ...props
    },
    ref
  ) => {
    const Component = interactive ? 'button' : 'div';

    const variantStyles: Record<PillVariant, { pill: string; dot: string }> = {
      default: {
        pill: 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]',
        dot: 'bg-[var(--text-muted)]',
      },
      muted: {
        pill: 'bg-[var(--surface-2)]/80 text-[var(--text-muted)] border-[var(--border)]',
        dot: 'bg-[var(--text-muted)]',
      },
      success: {
        pill: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/25',
        dot: 'bg-[var(--success)]',
      },
      warning: {
        pill: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/25',
        dot: 'bg-[var(--warning)]',
      },
      danger: {
        pill: 'bg-[var(--danger)]/10 text-[var(--danger)] border-[var(--danger)]/25',
        dot: 'bg-[var(--danger)]',
      },
      accent: {
        pill: 'bg-[var(--accent)]/10 text-[var(--accent)] border-[var(--accent)]/25',
        dot: 'bg-[var(--accent)]',
      },
    };

    return (
      <Component
        ref={ref}
        onClick={onClick}
        type={interactive ? 'button' : undefined}
        className={clsx(
          'inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium leading-none rounded-[var(--r-pill)] border transition-all duration-150 shrink-0 max-w-full select-none',
          interactive &&
            'cursor-pointer hover:border-[var(--border-hover)] hover:bg-[var(--surface-2)] active:translate-y-[0.5px] focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-1',
          variantStyles[variant].pill,
          className
        )}
        {...props}
      >
        {spinner ? (
          <Spinner size="xs" className="text-current shrink-0" />
        ) : dot ? (
          <span
            className={clsx(
              'w-1.5 h-1.5 rounded-full shrink-0',
              variantStyles[variant].dot,
              pulse && 'animate-pulse'
            )}
            aria-hidden="true"
          />
        ) : null}
        <span className="truncate max-w-[180px] sm:max-w-[240px]">{children}</span>
      </Component>
    );
  }
);

Pill.displayName = 'Pill';
