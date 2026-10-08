import React from 'react';
import { clsx } from 'clsx';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helper?: string;
  prefixIcon?: React.ReactNode;
  suffixIcon?: React.ReactNode;
  fullWidth?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      helper,
      prefixIcon,
      suffixIcon,
      fullWidth = true,
      className,
      disabled,
      id,
      ...props
    },
    ref
  ) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

    return (
      <div className={clsx('space-y-1.5', fullWidth && 'w-full')}>
        {label && (
          <label
            htmlFor={inputId}
            className="block text-[13px] font-medium text-[var(--text)] select-none"
          >
            {label}
          </label>
        )}

        <div className="relative flex items-center">
          {prefixIcon && (
            <div className="absolute left-3 flex items-center pointer-events-none text-[var(--text-muted)]">
              {prefixIcon}
            </div>
          )}

          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            className={clsx(
              'w-full bg-[var(--surface-2)] text-[var(--text)] border rounded-[var(--r-md)] text-[14px] px-3.5 py-2 min-h-[40px] placeholder:text-[var(--text-muted)]/60 transition-colors duration-150 focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-50 disabled:cursor-not-allowed',
              error ? 'border-[var(--danger)] focus:border-[var(--danger)]' : 'border-[var(--border)]',
              prefixIcon && 'pl-9',
              suffixIcon && 'pr-9',
              className
            )}
            {...props}
          />

          {suffixIcon && (
            <div className="absolute right-3 flex items-center text-[var(--text-muted)]">
              {suffixIcon}
            </div>
          )}
        </div>

        {error && (
          <p className="text-[12px] text-[var(--danger)] leading-tight">{error}</p>
        )}
        {!error && helper && (
          <p className="text-[12px] text-[var(--text-muted)] leading-tight">{helper}</p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
