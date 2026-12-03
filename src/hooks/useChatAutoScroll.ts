import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

interface UseChatAutoScrollOptions {
  /** Changes whenever switching to a different conversation/room (resets pin to bottom). */
  conversationKey: string;
  /** True while the conversation's initial message list is still loading. */
  isLoading: boolean;
  /** Number of rendered message items (triggers snap when new messages arrive while pinned). */
  itemCount: number;
  /** Optional live-streaming change signature (text/reasoning/tool counts). */
  streamSignal?: string;
}

const NEAR_BOTTOM_PX = 88;
const SHOW_BTN_PX = 220;

/**
 * Reliable chat viewport bottom-pinning hook:
 * - Always lands at the very latest message when opening or switching conversations (idle or streaming).
 * - Uses ResizeObserver on the message container so async images, `MEDIA:` previews, KaTeX, and code
 *   highlighting never leave an idle conversation stuck above the bottom.
 * - Immediately yields control whenever the user manually scrolls up (wheel/touch/scrollbar/timeline jump).
 */
export function useChatAutoScroll({
  conversationKey,
  isLoading,
  itemCount,
  streamSignal = '',
}: UseChatAutoScrollOptions) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const pinnedRef = useRef(true);
  const userInteractedRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const programmaticUntilRef = useRef(0);

  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [unpinnedBaseCount, setUnpinnedBaseCount] = useState<number | null>(null);
  const [dismissedNewPill, setDismissedNewPill] = useState(false);

  const jumpNow = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    const now = performance.now();
    programmaticUntilRef.current = now + (smooth ? 480 : 140);
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
    }
  }, []);

  const pinToBottom = useCallback(
    (smooth = false) => {
      pinnedRef.current = true;
      userInteractedRef.current = false;
      setShowScrollBtn(false);
      setUnpinnedBaseCount(null);
      setDismissedNewPill(false);
      jumpNow(smooth);
    },
    [jumpNow],
  );

  // 1) Switching conversations / rooms: unconditionally re-pin to the latest message!
  useLayoutEffect(() => {
    pinnedRef.current = true;
    userInteractedRef.current = false;
    lastScrollTopRef.current = 0;
    setShowScrollBtn(false);
    setUnpinnedBaseCount(null);
    setDismissedNewPill(false);
    jumpNow(false);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      if (pinnedRef.current) jumpNow(false);
      raf2 = requestAnimationFrame(() => {
        if (pinnedRef.current) jumpNow(false);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [conversationKey, jumpNow]);

  // 2) Initial messages finishing load, new messages arriving, or streaming tokens updating while pinned
  useLayoutEffect(() => {
    if (isLoading || !pinnedRef.current) return;
    jumpNow(false);
    const raf = requestAnimationFrame(() => {
      if (pinnedRef.current) jumpNow(false);
    });
    return () => cancelAnimationFrame(raf);
  }, [conversationKey, isLoading, itemCount, streamSignal, jumpNow]);

  // 3) Observe height growth inside the message stream (async images, MEDIA cards, KaTeX, fonts, resize)
  useEffect(() => {
    const contentEl = contentRef.current;
    const scrollEl = scrollRef.current;
    if (!contentEl || !scrollEl || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver(() => {
      if (!pinnedRef.current) return;
      jumpNow(false);
    });
    ro.observe(contentEl);
    ro.observe(scrollEl);
    return () => ro.disconnect();
  }, [conversationKey, jumpNow]);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      userInteractedRef.current = true;
      programmaticUntilRef.current = 0;
    }
  }, []);

  const handleTouchStart = useCallback(() => {
    userInteractedRef.current = true;
    programmaticUntilRef.current = 0;
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // Clicking/dragging the native scrollbar track counts as manual scroll interaction
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (e.clientX >= rect.right - 18) {
      userInteractedRef.current = true;
      programmaticUntilRef.current = 0;
    }
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const inProgrammatic = performance.now() <= programmaticUntilRef.current;
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;

    if (dist <= NEAR_BOTTOM_PX) {
      pinnedRef.current = true;
      userInteractedRef.current = false;
      setShowScrollBtn(false);
      setUnpinnedBaseCount(null);
      setDismissedNewPill(false);
    } else if (!inProgrammatic) {
      if (scrolledUp || userInteractedRef.current) {
        pinnedRef.current = false;
      } else if (pinnedRef.current) {
        // Pure downward content growth while still pinned: keep viewport locked to latest message
        jumpNow(false);
        return;
      }
      const nextShow = !pinnedRef.current && dist > SHOW_BTN_PX;
      setShowScrollBtn(nextShow);
      if (nextShow) {
        setUnpinnedBaseCount((prev) => (prev === null ? itemCount : prev));
      }
    }

    lastScrollTopRef.current = el.scrollTop;
  }, [itemCount, jumpNow]);

  return {
    scrollRef,
    contentRef,
    showScrollBtn,
    unpinnedBaseCount,
    dismissedNewPill,
    setDismissedNewPill,
    pinToBottom,
    scrollHandlers: {
      onScroll: handleScroll,
      onWheel: handleWheel,
      onTouchStart: handleTouchStart,
      onPointerDown: handlePointerDown,
    },
  };
}
