import React from 'react';
import { clsx } from 'clsx';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  fullWidth = true,
  size = 'md',
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      className={clsx(
        'inline-flex p-1 bg-[var(--surface-2)] border border-[var(--border)] rounded-[var(--r-md)] select-none',
        fullWidth && 'w-full',
        className
      )}
    >
      {options.map((opt) => {
        const isSelected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChange(opt.value)}
            className={clsx(
              'flex-1 inline-flex items-center justify-center gap-1.5 font-medium rounded-[var(--r-sm)] transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-1',
              size === 'sm' ? 'px-2.5 py-1 text-[12px] min-h-[30px]' : 'px-3 py-1.5 text-[13px] min-h-[36px]',
              isSelected
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm font-semibold border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            )}
          >
            {opt.icon && <span className="shrink-0 text-[14px]">{opt.icon}</span>}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
