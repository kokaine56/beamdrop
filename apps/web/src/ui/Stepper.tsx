import React from 'react';
import { clsx } from 'clsx';
import { Check, X } from 'lucide-react';
import { Spinner } from './Spinner';

export type StepState = 'pending' | 'current' | 'completed' | 'error';

export interface StepItem {
  id: string;
  label: string;
  description?: string;
  state: StepState;
}

export interface StepperProps {
  steps: StepItem[];
  className?: string;
}

export const Stepper: React.FC<StepperProps> = ({ steps, className }) => {
  return (
    <div className={clsx('space-y-4 text-left', className)} role="list">
      {steps.map((step, idx) => {
        const isLast = idx === steps.length - 1;

        return (
          <div key={step.id} className="relative flex items-start gap-3.5" role="listitem">
            {/* Step Icon Badge */}
            <div className="relative flex flex-col items-center">
              <div
                className={clsx(
                  'w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-[12px] font-semibold transition-all duration-200 border',
                  step.state === 'completed' &&
                    'bg-[var(--success)]/15 border-[var(--success)]/30 text-[var(--success)]',
                  step.state === 'current' &&
                    'bg-[var(--accent)]/15 border-[var(--accent)]/40 text-[var(--accent)]',
                  step.state === 'error' &&
                    'bg-[var(--danger)]/15 border-[var(--danger)]/30 text-[var(--danger)]',
                  step.state === 'pending' &&
                    'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-muted)]'
                )}
              >
                {step.state === 'completed' && <Check size={14} strokeWidth={2.5} />}
                {step.state === 'current' && <Spinner size="xs" className="text-[var(--accent)]" />}
                {step.state === 'error' && <X size={14} strokeWidth={2.5} />}
                {step.state === 'pending' && <span>{idx + 1}</span>}
              </div>

              {/* Connecting line to next step */}
              {!isLast && (
                <div
                  className={clsx(
                    'w-[1.5px] h-6 mt-1 transition-colors duration-200',
                    step.state === 'completed' ? 'bg-[var(--success)]/40' : 'bg-[var(--border)]'
                  )}
                />
              )}
            </div>

            {/* Step Label & Description */}
            <div className="pt-0.5">
              <div
                className={clsx(
                  'text-[14px] font-medium leading-tight',
                  step.state === 'current'
                    ? 'text-[var(--text)] font-semibold'
                    : step.state === 'completed'
                    ? 'text-[var(--text)]'
                    : step.state === 'error'
                    ? 'text-[var(--danger)] font-semibold'
                    : 'text-[var(--text-muted)]'
                )}
              >
                {step.label}
              </div>
              {step.description && (
                <div
                  className={clsx(
                    'text-[12px] mt-0.5 leading-relaxed',
                    step.state === 'error' ? 'text-[var(--danger)]/90' : 'text-[var(--text-muted)]'
                  )}
                >
                  {step.description}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
