import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { isNativeAndroid, registerAndroidBackHandler } from '@/lib/nativeBridge';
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
  /** Force mobile Bottom Sheet presentation (auto-enabled on touch / Android / narrow viewports). */
  asSheet?: boolean;
  onClose: () => void;
}

const EDGE_MARGIN = 10;

export function ContextMenu({ open, x, y, title, subtitle, items, asSheet, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  const useSheet =
    typeof window !== 'undefined' &&
    Boolean(asSheet || isNativeAndroid() || window.innerWidth < 768);

  useLayoutEffect(() => {
    if (!open || useSheet) return;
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
  }, [open, useSheet, x, y, items.length]);

  // Android Back button closes open sheet/menu first
  useEffect(() => {
    if (!open) return;
    return registerAndroidBackHandler(() => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);

    if (useSheet) {
      return () => {
        window.removeEventListener('keydown', handleKeyDown, true);
      };
    }

    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose();
    };
    const handleResizeOrScroll = () => onClose();

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('resize', handleResizeOrScroll);
    window.addEventListener('scroll', handleResizeOrScroll, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResizeOrScroll);
      window.removeEventListener('scroll', handleResizeOrScroll, true);
    };
  }, [open, useSheet, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && useSheet ? (
        <motion.div
          key="context-sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-0 z-[75] flex items-end justify-center bg-black/45"
        >
          <motion.div
            ref={menuRef}
            role="menu"
            aria-label={title || '快捷操作菜单'}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-lg rounded-t-3xl bg-[var(--bg-surface)] border-t border-[var(--border-strong)] shadow-2xl select-none max-h-[82vh] flex flex-col overflow-hidden safe-area-bottom"
          >
            {/* Drag Handle */}
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <span className="h-1 w-10 rounded-full bg-[var(--border-strong)]" />
            </div>

            {title && (
              <div className="px-5 pt-1 pb-3 border-b border-[var(--border-subtle)] shrink-0">
                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{title}</div>
                {subtitle && (
                  <div className="text-xs font-mono-code text-[var(--text-muted)] truncate mt-0.5">
                    {subtitle}
                  </div>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5">
              {items.map((entry, idx) => {
                if (entry.type === 'divider') {
                  return (
                    <div
                      key={entry.id ?? `div-${idx}`}
                      role="separator"
                      className="my-2 mx-2 border-t border-[var(--border-subtle)]"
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
                      'w-full flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-[14.5px] font-medium text-left transition-colors active:bg-[var(--bg-active)]',
                      entry.disabled
                        ? 'opacity-40 cursor-not-allowed text-[var(--text-muted)]'
                        : entry.danger
                          ? 'text-[var(--err)] hover:bg-[var(--err-soft)] cursor-pointer'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer',
                    )}
                  >
                    <span className="flex items-center gap-3 min-w-0">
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
                      <span className="text-xs text-[var(--text-muted)] shrink-0 tabular-nums">
                        {entry.hint}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="px-3 pt-1.5 pb-3 border-t border-[var(--border-subtle)] shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-2xl bg-[var(--bg-surface-2)] py-2.5 text-sm font-medium text-[var(--text-primary)] active:bg-[var(--bg-active)] transition-colors cursor-pointer"
              >
                取消
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : open ? (
        <motion.div
          key="context-desktop-popover"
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
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
