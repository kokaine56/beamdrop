import React from 'react';
import { clsx } from 'clsx';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ padding = 'md', interactive = false, className, children, ...props }, ref) => {
    const paddingStyles = {
      none: 'p-0',
      sm: 'p-3 sm:p-4',
      md: 'p-4 sm:p-5',
      lg: 'p-5 sm:p-6',
    };

    return (
      <div
        ref={ref}
        className={clsx(
          'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] rounded-[var(--r-lg)] transition-all duration-150',
          paddingStyles[padding],
          interactive &&
            'cursor-pointer hover:border-[var(--border-hover)] hover:bg-[var(--surface-2)]/60 active:translate-y-[0.5px]',
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';
