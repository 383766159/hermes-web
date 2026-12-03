import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, ChevronDown } from 'lucide-react';
import { prefersReducedMotion } from '@/lib/motion';
import { cn } from '@/lib/cn';

const GAP = 14;
const PILL_H = 28;
const MAX_WIDTH = 340;
const SLACK = 28;
const TAIL = 96;
const HEADING_SEL = 'h1,h2,h3,h4';

interface OutlineHeading {
  node: HTMLElement;
  text: string;
  depth: number;
}

function headingsIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(HEADING_SEL)).filter(
    (node) => !node.closest('blockquote,table,details') && (node.textContent?.trim() ?? '') !== '',
  );
}

function outlineOf(nodes: HTMLElement[]): OutlineHeading[] {
  if (nodes.length < 2) return [];
  const levels = nodes.map((n) => Number(n.tagName.slice(1)));
  const top = Math.min(...levels);
  return nodes.map((node, i) => ({
    node,
    text: (node.textContent ?? '').trim().replace(/\s+/g, ' '),
    depth: Math.min(levels[i] - top, 2),
  }));
}

function sectionAt(tops: number[], line: number): number {
  let at = -1;
  for (let i = 0; i < tops.length; i += 1) {
    if (tops[i] > line) break;
    at = i;
  }
  return at;
}

interface ReadingBand {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function readingBand(scroller: HTMLElement): ReadingBand {
  const box = scroller.getBoundingClientRect();
  const heads = Array.from(document.querySelectorAll<HTMLElement>('[data-chat-header-island]'))
    .map((n) => n.getBoundingClientRect())
    .filter((r) => r.height > 0 && r.left < box.right && r.right > box.left && r.bottom > box.top && r.bottom < box.bottom);
  const top = Math.max(box.top + 56, heads.length > 0 ? Math.max(...heads.map((r) => r.bottom)) : 0);
  return { top: top + GAP, bottom: box.bottom - 12, left: box.left, right: box.right };
}

// Shared ResizeObserver & scroll listener pool so 300 messages never add 300 listeners!
let sharedResizeObs: ResizeObserver | null = null;
const sizedCallbacks = new WeakMap<Element, Set<() => void>>();

function watchSize(node: Element, onSize: () => void): () => void {
  if (typeof ResizeObserver !== 'function') return () => undefined;
  sharedResizeObs ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      sizedCallbacks.get(entry.target)?.forEach((cb) => cb());
    }
  });
  let set = sizedCallbacks.get(node);
  if (!set) {
    set = new Set();
    sizedCallbacks.set(node, set);
    sharedResizeObs.observe(node);
  }
  set.add(onSize);
  return () => {
    const cur = sizedCallbacks.get(node);
    if (!cur) return;
    cur.delete(onSize);
    if (cur.size === 0) {
      sizedCallbacks.delete(node);
      sharedResizeObs?.unobserve(node);
    }
  };
}

type FrameCb = (band: ReadingBand) => void;
const scrollFollowers = new Map<HTMLElement, Set<FrameCb>>();
let rafId = 0;

function flushScrollMeasure() {
  rafId = 0;
  for (const [scroller, listeners] of scrollFollowers) {
    const band = readingBand(scroller);
    listeners.forEach((cb) => cb(band));
  }
}

function scheduleScrollMeasure() {
  if (!rafId) rafId = requestAnimationFrame(flushScrollMeasure);
}

function followScroll(scroller: HTMLElement, onFrame: FrameCb): () => void {
  if (scrollFollowers.size === 0) {
    window.addEventListener('resize', scheduleScrollMeasure);
  }
  let set = scrollFollowers.get(scroller);
  if (!set) {
    set = new Set();
    scrollFollowers.set(scroller, set);
    scroller.addEventListener('scroll', scheduleScrollMeasure, { passive: true });
  }
  set.add(onFrame);
  scheduleScrollMeasure();
  return () => {
    const cur = scrollFollowers.get(scroller);
    if (!cur) return;
    cur.delete(onFrame);
    if (cur.size === 0) {
      scrollFollowers.delete(scroller);
      scroller.removeEventListener('scroll', scheduleScrollMeasure);
    }
    if (scrollFollowers.size === 0) {
      window.removeEventListener('resize', scheduleScrollMeasure);
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}

interface PillView {
  top: number;
  left: number;
  maxWidth: number;
  current: number;
}

/**
 * Floating reading guide pill for tall assistant replies (inspired by DS-Bot's `reading.js`).
 * Appears below the floating header pill when a long reply's top has scrolled out of view:
 * - Click `↑` to jump to the start of this reply
 * - Click section title to open the reply's Markdown heading TOC
 */
export function ReplyGuide({
  boxRef,
  active,
}: {
  boxRef: RefObject<HTMLElement | null>;
  active: boolean;
}) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [isLong, setIsLong] = useState(false);
  const [view, setView] = useState<PillView | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const node = boxRef.current;
    const own = active && node ? node.closest<HTMLElement>('[data-chat-scroll]') : null;
    setScroller(own);
    if (!own || !node) {
      setIsLong(false);
      return undefined;
    }
    const check = () => {
      const band = readingBand(own);
      setIsLong(node.getBoundingClientRect().height > (band.bottom - band.top) * 0.72);
    };
    check();
    const s1 = watchSize(node, check);
    const s2 = watchSize(own, check);
    return () => {
      s1();
      s2();
    };
  }, [boxRef, active]);

  useEffect(() => {
    if (!isLong || !scroller) {
      setView(null);
      return undefined;
    }
    return followScroll(scroller, (band) => {
      const node = boxRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (rect.height <= band.bottom - band.top) {
        setView(null);
        return;
      }
      const left = Math.max(rect.left, band.left + GAP);
      const top = band.top;
      if (rect.top >= top - GAP || rect.bottom < top + PILL_H + TAIL) {
        setView(null);
        return;
      }
      const hs = headingsIn(node);
      const current = sectionAt(
        hs.map((h) => h.getBoundingClientRect().top),
        top + PILL_H + SLACK,
      );
      const maxWidth = Math.max(140, Math.min(MAX_WIDTH, Math.round(band.right - left - GAP)));
      const next: PillView = { top: Math.round(top), left: Math.round(left), maxWidth, current };
      setView((prev) =>
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.maxWidth === next.maxWidth &&
        prev.current === next.current
          ? prev
          : next,
      );
    });
  }, [isLong, scroller, boxRef]);

  useEffect(() => {
    if (!view) setMenuOpen(false);
  }, [view]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (popRef.current?.contains(e.target as Node) || triggerRef.current?.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!menuOpen || !popRef.current) return;
    const cur = popRef.current.querySelector<HTMLButtonElement>('[aria-current="true"]');
    cur?.scrollIntoView({ block: 'nearest' });
  }, [menuOpen]);

  if (!view || !scroller || !boxRef.current) return null;

  const nodes = headingsIn(boxRef.current);
  const outline = outlineOf(nodes);

  const glideBy = (delta: number) => {
    scroller.scrollTo({
      top: Math.max(0, scroller.scrollTop + delta),
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const toStart = () => {
    setMenuOpen(false);
    if (boxRef.current) {
      glideBy(boxRef.current.getBoundingClientRect().top - readingBand(scroller).top + GAP);
    }
  };

  const toSection = (idx: number) => {
    setMenuOpen(false);
    const heading = outline[idx]?.node;
    if (heading) {
      glideBy(heading.getBoundingClientRect().top - view.top - PILL_H - GAP);
    }
  };

  const label = outline[view.current]?.text ?? '本条目录';

  return createPortal(
    <div
      style={{ top: view.top, left: view.left, maxWidth: view.maxWidth }}
      className="hb-glass-pill fixed z-20 inline-flex h-7 items-center rounded-full px-0.5 text-[11.5px] text-[var(--text-secondary)] animate-in fade-in duration-150"
    >
      {outline.length === 0 ? (
        <button
          type="button"
          onClick={toStart}
          className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <ArrowUp className="w-3 h-3 shrink-0" />
          <span>回到回复开头</span>
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={toStart}
            title="回到本条回复开头"
            aria-label="回到本条回复开头"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <span className="h-3 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title={label}
            className={cn(
              'inline-flex h-6 min-w-0 items-center gap-1 rounded-full px-2 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer',
              menuOpen && 'bg-[var(--bg-hover)] text-[var(--text-primary)]',
            )}
          >
            <span className="truncate font-medium">{label}</span>
            <ChevronDown className={cn('w-3 h-3 shrink-0 transition-transform', menuOpen && 'rotate-180')} />
          </button>
        </>
      )}

      {menuOpen && outline.length > 0 && (
        <div
          ref={popRef}
          role="menu"
          aria-label="本条回复章节目录"
          style={{ backgroundColor: 'var(--bg-surface)' }}
          className="absolute top-[calc(100%+6px)] left-0 z-30 min-w-[210px] max-w-[min(340px,calc(100vw-32px))] max-h-[55vh] overflow-y-auto rounded-2xl border border-[var(--border-strong)] p-1.5 shadow-[var(--shadow-float)] space-y-0.5"
        >
          {outline.map((entry, idx) => {
            const active = idx === view.current;
            return (
              <button
                key={`${entry.text}-${idx}`}
                type="button"
                role="menuitem"
                aria-current={active ? 'true' : undefined}
                onClick={() => toSection(idx)}
                style={{ paddingLeft: 10 + entry.depth * 12 }}
                className={cn(
                  'w-full flex items-center rounded-xl pr-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer',
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                <span className="truncate">{entry.text}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>,
    document.body,
  );
}
