import React from 'react';
import { cn } from '@/lib/cn';

export type BadgeTone = 'neutral' | 'ok' | 'warn' | 'err' | 'accent';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
  pulse?: boolean;
}

const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
  ok: 'bg-[var(--ok-soft)] text-[var(--ok)] border-[var(--ok)]/25',
  warn: 'bg-[var(--warn-soft)] text-[var(--warn)] border-[var(--warn)]/25',
  err: 'bg-[var(--err-soft)] text-[var(--err)] border-[var(--err)]/25',
  accent: 'bg-[var(--accent-soft)] text-[var(--accent-strong)] border-[var(--accent)]/25',
};

const DOT_COLORS: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--text-muted)]',
  ok: 'bg-[var(--ok)]',
  warn: 'bg-[var(--warn)]',
  err: 'bg-[var(--err)]',
  accent: 'bg-[var(--accent-strong)]',
};

export function Badge({ tone = 'neutral', dot = false, pulse = false, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 tracking-wide whitespace-nowrap',
        TONES[tone],
        className,
      )}
      {...rest}
    >
      {dot && (
        <span className="relative flex h-1.5 w-1.5">
          {pulse && <span className={cn('absolute inline-flex h-full w-full rounded-full live-pulse-ring', DOT_COLORS[tone])} />}
          <span className={cn('relative inline-flex h-1.5 w-1.5 rounded-full', DOT_COLORS[tone])} />
        </span>
      )}
      {children}
    </span>
  );
}
