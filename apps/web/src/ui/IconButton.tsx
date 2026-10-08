import React from 'react';
import { clsx } from 'clsx';
import { Spinner } from './Spinner';

export type IconButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type IconButtonSize = 'sm' | 'md' | 'lg';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  loading?: boolean;
  'aria-label': string; // Required for a11y
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      variant = 'ghost',
      size = 'md',
      loading = false,
      className,
      disabled,
      children,
      'aria-label': ariaLabel,
      ...props
    },
    ref
  ) => {
    const baseStyles =
      'inline-flex items-center justify-center font-medium select-none transition-all duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-2 active:translate-y-[0.5px]';

    const sizeStyles: Record<IconButtonSize, string> = {
      sm: 'w-8 h-8 sm:w-8 sm:h-8 min-w-[36px] min-h-[36px] rounded-[var(--r-sm)] text-[14px]',
      md: 'w-10 h-10 min-w-[44px] min-h-[44px] rounded-[var(--r-md)] text-[16px]',
      lg: 'w-12 h-12 min-w-[48px] min-h-[48px] rounded-[var(--r-md)] text-[18px]',
    };

    const variantStyles: Record<IconButtonVariant, string> = {
      primary:
        'bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-95 active:opacity-90 shadow-sm border border-white/10',
      secondary:
        'bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] hover:border-[var(--border-hover)] hover:bg-[var(--surface)] active:bg-[var(--surface-2)]',
      ghost:
        'bg-transparent text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] border border-transparent',
      danger:
        'bg-[var(--danger)]/10 text-[var(--danger)] border border-[var(--danger)]/25 hover:bg-[var(--danger)]/20 active:bg-[var(--danger)]/30',
    };

    return (
      <button
        ref={ref}
        aria-label={ariaLabel}
        title={ariaLabel}
        disabled={disabled || loading}
        className={clsx(
          baseStyles,
          sizeStyles[size],
          variantStyles[variant],
          className
        )}
        {...props}
      >
        {loading ? <Spinner size="sm" className="text-current" /> : children}
      </button>
    );
  }
);

IconButton.displayName = 'IconButton';
