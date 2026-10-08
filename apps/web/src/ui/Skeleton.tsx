import React from 'react';
import { clsx } from 'clsx';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  width?: string | number;
  height?: string | number;
  rounded?: 'sm' | 'md' | 'lg' | 'pill' | 'circle';
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width,
  height,
  rounded = 'md',
  className,
  style,
  ...props
}) => {
  const roundedStyles = {
    sm: 'rounded-[var(--r-sm)]',
    md: 'rounded-[var(--r-md)]',
    lg: 'rounded-[var(--r-lg)]',
    pill: 'rounded-[var(--r-pill)]',
    circle: 'rounded-full',
  };

  return (
    <div
      className={clsx(
        'bg-[var(--surface-2)]/80 relative overflow-hidden animate-pulse',
        roundedStyles[rounded],
        className
      )}
      style={{
        width,
        height,
        ...style,
      }}
      aria-hidden="true"
      {...props}
    />
  );
};
