import type React from 'react';
import { useCallback, useRef } from 'react';
import { triggerNativeHaptic } from '@/lib/nativeBridge';

export interface LongPressPosition {
  x: number;
  y: number;
  isTouch: boolean;
}

export interface LongPressOptions {
  /** Hold duration in ms before triggering (default 420ms). */
  delayMs?: number;
  /** Max finger drift in px before cancelling long-press so scrolling never misfires (default 10px). */
  moveTolerancePx?: number;
}

/**
 * Reusable touch long-press controller (replaces desktop right-click on phones).
 *
 * Returns a factory `bind(onLongPress)` that attaches touch/pointer listeners
 * and a `consumeClickIfLongPressed()` guard so releasing after a long-press
 * does not trigger the element's normal `onClick`.
 */
export function useLongPress(options: LongPressOptions = {}) {
  const delayMs = options.delayMs ?? 420;
  const moveTolerancePx = options.moveTolerancePx ?? 10;

  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const firedAtRef = useRef<number>(0);

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  }, []);

  const wasJustLongPressed = useCallback(() => {
    return Date.now() - firedAtRef.current < 450;
  }, []);

  const bind = useCallback(
    (onTrigger: (pos: LongPressPosition) => void) => ({
      onTouchStart: (e: React.TouchEvent) => {
        if (e.touches.length !== 1) {
          cancel();
          return;
        }
        const touch = e.touches[0];
        const x = touch.clientX;
        const y = touch.clientY;
        startRef.current = { x, y };
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          firedAtRef.current = Date.now();
          triggerNativeHaptic('medium');
          onTrigger({ x, y, isTouch: true });
        }, delayMs);
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (!startRef.current || e.touches.length !== 1) {
          cancel();
          return;
        }
        const touch = e.touches[0];
        const dx = Math.abs(touch.clientX - startRef.current.x);
        const dy = Math.abs(touch.clientY - startRef.current.y);
        if (dx > moveTolerancePx || dy > moveTolerancePx) {
          cancel();
        }
      },
      onTouchEnd: () => cancel(),
      onTouchCancel: () => cancel(),
    }),
    [cancel, delayMs, moveTolerancePx],
  );

  return { bind, cancel, wasJustLongPressed };
}
