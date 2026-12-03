import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  sub?: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'default' | 'pill' | 'panel';
  align?: 'left' | 'right';
  prefix?: React.ReactNode;
  selectedLabel?: string;
  ariaLabel?: string;
  title?: string;
  searchable?: boolean;
}

interface MenuPos {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function Select({
  value,
  onChange,
  options,
  placeholder = '请选择…',
  disabled = false,
  className,
  menuClassName,
  size = 'md',
  variant = 'default',
  align = 'left',
  prefix,
  selectedLabel,
  ariaLabel,
  title,
  searchable,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [pos, setPos] = useState<MenuPos | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable ?? options.length >= 16;

  const selectedOpt = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.sub && o.sub.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const computePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const gap = 5;

    const minWidth = Math.min(Math.max(rect.width, 168), vw - margin * 2);
    const estHeight = Math.min(280, options.length * 34 + (showSearch ? 44 : 12));
    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;

    const flipTop = spaceBelow < Math.min(estHeight, 180) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, flipTop ? spaceAbove : spaceBelow));

    let left = align === 'right' ? rect.right - minWidth : rect.left;
    if (left + minWidth > vw - margin) left = vw - margin - minWidth;
    if (left < margin) left = margin;

    setPos({
      placement: flipTop ? 'top' : 'bottom',
      top: flipTop ? undefined : rect.bottom + gap,
      bottom: flipTop ? vh - rect.top + gap : undefined,
      left,
      minWidth,
      maxHeight,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePos();
    const onResizeOrScroll = (e: Event) => {
      // Allow scrolling inside the dropdown list itself without closing/jumping
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      computePos();
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, options.length, showSearch, align]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const idx = options.findIndex((o) => o.value === value);
    setActiveIdx(idx >= 0 ? idx : 0);
    if (showSearch) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [open, value, options, showSearch]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        (triggerRef.current && target && triggerRef.current.contains(target)) ||
        (menuRef.current && target && menuRef.current.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (filteredOptions.length > 0 ? (i + 1) % filteredOptions.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) =>
          filteredOptions.length > 0 ? (i - 1 + filteredOptions.length) % filteredOptions.length : 0,
        );
      } else if (e.key === 'Enter') {
        if (filteredOptions[activeIdx] && !filteredOptions[activeIdx].disabled) {
          e.preventDefault();
          e.stopPropagation();
          onChange(filteredOptions[activeIdx].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, filteredOptions, activeIdx, onChange]);

  const sizeClass =
    size === 'xs'
      ? 'h-7 px-2.5 text-xs'
      : size === 'sm'
        ? 'h-8 px-2.5 text-xs'
        : 'h-9 px-3 text-sm';

  const variantClass =
    variant === 'pill'
      ? 'rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
      : variant === 'panel'
        ? 'rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
        : 'rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]';

  const displayText = selectedLabel ?? selectedOpt?.label ?? (value || placeholder);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
        }}
        className={cn(
          'inline-flex items-center justify-between gap-2 text-left text-[var(--text-primary)] transition-colors cursor-pointer select-none focus:outline-none disabled:opacity-50 disabled:pointer-events-none',
          sizeClass,
          variantClass,
          open && 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]',
          className,
        )}
      >
        <span className="flex items-center gap-1.5 min-w-0 flex-1">
          {prefix && <span className="shrink-0 flex items-center text-[var(--text-muted)]">{prefix}</span>}
          <span className={cn('truncate', !selectedOpt && !selectedLabel && !value && 'text-[var(--text-muted)]')}>
            {displayText}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150',
            open && 'rotate-180 text-[var(--text-primary)]',
          )}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                role="listbox"
                initial={{ opacity: 0, scale: 0.97, y: pos.placement === 'top' ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: pos.placement === 'top' ? 3 : -3 }}
                transition={{ duration: 0.13, ease: 'easeOut' }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                  minWidth: pos.minWidth,
                  maxWidth: 'calc(100vw - 20px)',
                  backgroundColor: 'var(--bg-surface)',
                }}
                className={cn(
                  'z-[95] overflow-hidden rounded-xl border border-[var(--border-strong)] shadow-[var(--shadow-float)] p-1',
                  menuClassName,
                )}
              >
                {showSearch && (
                  <div className="relative px-1 pb-1 mb-1 border-b border-[var(--border-subtle)]">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 -mt-0.5" />
                    <input
                      ref={searchRef}
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setActiveIdx(0);
                      }}
                      placeholder="搜索选项…"
                      className="w-full h-7 pl-7 pr-2 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}

                <div
                  style={{ maxHeight: pos.maxHeight - (showSearch ? 40 : 8) }}
                  className="overflow-y-auto space-y-0.5"
                >
                  {filteredOptions.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">无匹配选项</div>
                  ) : (
                    filteredOptions.map((opt, idx) => {
                      const isSelected = opt.value === value;
                      const isHighlighted = idx === activeIdx;
                      return (
                        <button
                          key={`${opt.value}-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => {
                            if (opt.disabled) return;
                            onChange(opt.value);
                            setOpen(false);
                            triggerRef.current?.focus();
                          }}
                          className={cn(
                            'w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none',
                            isSelected
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] font-medium'
                              : isHighlighted
                                ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{opt.label}</span>
                            {opt.sub && (
                              <span className="block truncate text-[10.5px] text-[var(--text-muted)] font-normal">
                                {opt.sub}
                              </span>
                            )}
                          </span>
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--accent-strong)]" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
