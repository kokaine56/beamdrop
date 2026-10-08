import React, { useRef, useEffect } from 'react';
import { clsx } from 'clsx';

export interface TextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  maxLines?: number;
  minLines?: number;
  onEnterSubmit?: () => void;
  fullWidth?: boolean;
}

export const TextArea = React.forwardRef<HTMLTextAreaElement, TextAreaProps>(
  (
    {
      maxLines = 6,
      minLines = 1,
      onEnterSubmit,
      fullWidth = true,
      className,
      value,
      onChange,
      onKeyDown,
      ...props
    },
    ref
  ) => {
    const internalRef = useRef<HTMLTextAreaElement | null>(null);

    const adjustHeight = () => {
      const textarea = internalRef.current;
      if (!textarea) return;

      textarea.style.height = 'auto';
      const lineHeight = 20; // approximate line height in px
      const minHeight = minLines * lineHeight + 18;
      const maxHeight = maxLines * lineHeight + 18;

      const newHeight = Math.min(Math.max(textarea.scrollHeight, minHeight), maxHeight);
      textarea.style.height = `${newHeight}px`;
    };

    useEffect(() => {
      adjustHeight();
    }, [value]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        if (onEnterSubmit) {
          e.preventDefault();
          onEnterSubmit();
          return;
        }
      }
      onKeyDown?.(e);
    };

    return (
      <textarea
        ref={(el) => {
          internalRef.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) (ref as React.MutableRefObject<HTMLTextAreaElement | null>).current = el;
        }}
        value={value}
        onChange={(e) => {
          adjustHeight();
          onChange?.(e);
        }}
        onKeyDown={handleKeyDown}
        rows={minLines}
        className={clsx(
          'bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] rounded-[var(--r-md)] text-[14px] px-3.5 py-2.5 resize-none transition-colors duration-150 placeholder:text-[var(--text-muted)]/60 focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] overflow-y-auto leading-relaxed',
          fullWidth && 'w-full',
          className
        )}
        {...props}
      />
    );
  }
);

TextArea.displayName = 'TextArea';
