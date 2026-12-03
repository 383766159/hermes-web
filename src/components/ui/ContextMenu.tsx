import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/cn';

export type ContextMenuEntry =
  | { type: 'divider'; id?: string }
  | {
      type?: 'item';
      id: string;
      label: string;
      hint?: string;
      icon?: React.ReactNode;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    };

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  title?: string;
  subtitle?: string;
  items: ContextMenuEntry[];
  onClose: () => void;
}

const EDGE_MARGIN = 10;

export function ContextMenu({ open, x, y, title, subtitle, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    if (!open) return;
    const el = menuRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = el?.getBoundingClientRect();
    const w = rect?.width ?? 220;
    const h = rect?.height ?? 260;

    let left = x;
    let top = y;
    if (left + w + EDGE_MARGIN > vw) left = Math.max(EDGE_MARGIN, vw - w - EDGE_MARGIN);
    if (top + h + EDGE_MARGIN > vh) top = Math.max(EDGE_MARGIN, vh - h - EDGE_MARGIN);
    setPos({ left, top });
  }, [open, x, y, items.length]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const handleResizeOrScroll = () => onClose();

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResizeOrScroll);
    window.addEventListener('scroll', handleResizeOrScroll, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResizeOrScroll);
      window.removeEventListener('scroll', handleResizeOrScroll, true);
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          role="menu"
          aria-label={title || '快捷操作菜单'}
          initial={{ opacity: 0, scale: 0.96, y: -3 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: -2 }}
          transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
          style={{ left: pos.left, top: pos.top }}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed z-[70] min-w-[216px] max-w-[272px] origin-top-left rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-[var(--shadow-float)] py-1.5 select-none"
        >
          {title && (
            <div className="px-3.5 pt-1.5 pb-2 mb-1 border-b border-[var(--border-subtle)]">
              <div className="text-xs font-medium text-[var(--text-muted)] truncate">{title}</div>
              {subtitle && (
                <div className="text-[10.5px] font-mono-code text-[var(--text-muted)]/75 truncate mt-0.5">
                  {subtitle}
                </div>
              )}
            </div>
          )}

          <div className="px-1.5 space-y-0.5">
            {items.map((entry, idx) => {
              if (entry.type === 'divider') {
                return (
                  <div
                    key={entry.id ?? `div-${idx}`}
                    role="separator"
                    className="my-1.5 mx-1.5 border-t border-[var(--border-subtle)]"
                  />
                );
              }
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  disabled={entry.disabled}
                  onClick={() => {
                    if (entry.disabled) return;
                    onClose();
                    entry.onSelect();
                  }}
                  className={cn(
                    'w-full flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-[13px] text-left transition-colors',
                    entry.disabled
                      ? 'opacity-40 cursor-not-allowed text-[var(--text-muted)]'
                      : entry.danger
                        ? 'text-[var(--err)] hover:bg-[var(--err-soft)] cursor-pointer'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer',
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {entry.icon && (
                      <span
                        className={cn(
                          'shrink-0 flex items-center justify-center',
                          entry.danger ? 'text-[var(--err)]' : 'text-[var(--text-muted)]',
                        )}
                      >
                        {entry.icon}
                      </span>
                    )}
                    <span className="truncate">{entry.label}</span>
                  </span>
                  {entry.hint && (
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                      {entry.hint}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
