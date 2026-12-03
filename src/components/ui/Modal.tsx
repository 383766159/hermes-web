import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'center' | 'drawer';
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

const WIDTHS = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  variant = 'center',
  children,
  footer,
  className,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={cn(
            'fixed inset-0 z-50 flex bg-black/38 backdrop-blur-[4px]',
            variant === 'center' ? 'items-center justify-center p-4' : 'items-stretch justify-end',
          )}
          role="dialog"
          aria-modal="true"
          aria-label={title || '对话框'}
        >
          <motion.div
            initial={variant === 'center' ? { opacity: 0, scale: 0.96, y: 10 } : { x: '100%', opacity: 0.6 }}
            animate={variant === 'center' ? { opacity: 1, scale: 1, y: 0 } : { x: 0, opacity: 1 }}
            exit={variant === 'center' ? { opacity: 0, scale: 0.97, y: 8 } : { x: '100%', opacity: 0.6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            style={{ backgroundColor: 'var(--bg-surface)' }}
            className={cn(
              'flex flex-col overflow-hidden shadow-[var(--shadow-float)] border border-[var(--border-strong)]',
              variant === 'center'
                ? cn('w-full max-h-[86vh] rounded-2xl', WIDTHS[size])
                : cn('w-full h-full rounded-none sm:rounded-l-2xl', size === 'sm' ? 'max-w-md' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg'),
              className,
            )}
          >
            {(title || subtitle) && (
              <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4 shrink-0">
                <div className="min-w-0">
                  {title && <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">{title}</h2>}
                  {subtitle && <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">{subtitle}</p>}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="flex items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] px-5 py-3.5 shrink-0 bg-[var(--bg-panel)]">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
