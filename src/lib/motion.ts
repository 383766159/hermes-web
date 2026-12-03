import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

export type MotionLevel = 'quiet' | 'normal' | 'lively';

export interface SpringCurve {
  duration: number;
  easing: string;
  stiffness: number;
  damping: number;
  progress: (ms: number) => number;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.dataset.motion === 'quiet') return true;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/**
 * Samples a damped physical spring (mass = 1) into a CSS `linear(...)` easing curve
 * alongside its settled duration and exact `progress(ms)` evaluator.
 */
export function springEasing(stiffness: number, damping: number): SpringCurve {
  const w0 = Math.sqrt(stiffness);
  const zeta = damping / (2 * w0);
  const at = (t: number) => {
    if (zeta >= 1) return 1 - (1 + w0 * t) * Math.exp(-w0 * t);
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  };
  let end = 0.05;
  while (end < 2 && Math.abs(1 - at(end)) > 0.001) end += 0.01;
  const points = Array.from({ length: 25 }, (_, i) => (i === 24 ? 1 : at((end * i) / 24)).toFixed(4));
  const duration = Math.round(end * 1000);
  const progress = (ms: number) => (ms >= duration ? 1 : ms <= 0 ? 0 : at(ms / 1000));
  return { duration, easing: `linear(${points.join(',')})`, stiffness, damping, progress };
}

/** Surface reshape & drawer/pill glides (ω=20, ζ=0.78). */
export const SPRING_SHAPE = springEasing(400, 31.2);
/** Crisp tactile tap response (ω=30, ζ=0.8). */
export const SPRING_TAP = springEasing(900, 48);
/** Slightly bouncy pop for badges, checkmarks & icon swaps. */
export const SPRING_POP = springEasing(500, 22);
/** Dual-spring segmented thumb: leading edge runs faster than trailing edge so the capsule stretches into motion. */
export const SPRING_LEAD = springEasing(784, 48.2);
export const SPRING_TRAIL = springEasing(289, 29.2);

interface SpringState {
  x: number;
  v: number;
  to: number;
  k: number;
  c: number;
}

function createLiveSprings(apply: (values: Record<string, number>) => void) {
  const values = new Map<string, SpringState>();
  const current: Record<string, number> = {};
  let frame = 0;
  let last = 0;

  const step = (now: number) => {
    const dt = Math.min(0.5, Math.max(0.001, (now - last) / 1000));
    last = now;
    const steps = Math.ceil(dt * 240);
    const h = dt / steps;
    let moving = false;
    for (const [key, val] of values) {
      for (let i = 0; i < steps; i += 1) {
        val.v += (-val.k * (val.x - val.to) - val.c * val.v) * h;
        val.x += val.v * h;
      }
      if (Math.abs(val.x - val.to) < 0.05 && Math.abs(val.v) < 1) {
        val.x = val.to;
        val.v = 0;
      } else {
        moving = true;
      }
      current[key] = val.x;
    }
    apply(current);
    frame = moving ? requestAnimationFrame(step) : 0;
  };

  return {
    target(): Record<string, number> | null {
      if (!values.size) return null;
      const out: Record<string, number> = {};
      for (const [key, val] of values) out[key] = val.to;
      return out;
    },
    set(targets: Record<string, number>, curves: Record<string, SpringCurve>, jump: boolean) {
      for (const [key, to] of Object.entries(targets)) {
        const existing = values.get(key);
        const { stiffness: k, damping: c } = curves[key];
        if (!existing || jump) {
          values.set(key, { x: to, v: 0, to, k, c });
          current[key] = to;
        } else {
          existing.to = to;
          existing.k = k;
          existing.c = c;
        }
      }
      if (jump) {
        cancelAnimationFrame(frame);
        frame = 0;
        apply(current);
        return;
      }
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(step);
      }
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

const DEFAULT_CHOSEN = '[aria-selected="true"],[aria-pressed="true"],[aria-current="page"]';

/**
 * Dual-spring elastic segmented thumb hook (inspired by DS-Bot's `useGlide`).
 * Leading edge runs `SPRING_LEAD`, trailing edge runs `SPRING_TRAIL`, preserving
 * momentum when switching mid-flight for a silky liquid-pill stretch feel.
 */
export function useGlide(
  key: string,
  options: {
    axis?: 'x' | 'y';
    selector?: string;
    lead?: SpringCurve;
    trail?: SpringCurve;
    box?: RefObject<HTMLDivElement | null>;
  } = {},
) {
  const { axis = 'x', selector = DEFAULT_CHOSEN, lead = SPRING_LEAD, trail = SPRING_TRAIL, box: given } = options;
  const ownBox = useRef<HTMLDivElement | null>(null);
  const box = given ?? ownBox;
  const thumb = useRef<HTMLSpanElement | null>(null);

  const own = useRef<{
    key: string | undefined;
    axis: 'x' | 'y';
    node: HTMLElement | null;
    observer: ResizeObserver | null;
    springs: ReturnType<typeof createLiveSprings>;
  } | null>(null);

  if (own.current === null) {
    own.current = {
      key: undefined,
      axis,
      node: null,
      observer: null,
      springs: createLiveSprings(({ start, end }) => {
        const knob = thumb.current;
        if (!knob || !own.current) return;
        const curAxis = own.current.axis;
        knob.style.transform = curAxis === 'x' ? `translateX(${start}px)` : `translateY(${start}px)`;
        knob.style[curAxis === 'x' ? 'width' : 'height'] = `${Math.max(0, end - start)}px`;
      }),
    };
  }

  const place = (jump: boolean) => {
    const container = box.current;
    const knob = thumb.current;
    if (!container || !knob || !own.current) return;
    const curAxis = own.current.axis;
    const chosen = container.querySelector<HTMLElement>(selector);
    if (!chosen) {
      knob.dataset.hidden = '';
      return;
    }
    const start = curAxis === 'x' ? chosen.offsetLeft : chosen.offsetTop;
    const end = start + (curAxis === 'x' ? chosen.offsetWidth : chosen.offsetHeight);
    const { springs } = own.current;
    const before = springs.target();
    const hidden = knob.dataset.hidden !== undefined;
    if (jump && !hidden && before?.start === start && before?.end === end && container.dataset.glide !== undefined) {
      return;
    }
    delete knob.dataset.hidden;
    const forward = before === null || start >= before.start;
    springs.set(
      { start, end },
      forward ? { start: trail, end: lead } : { start: lead, end: trail },
      jump || hidden || before === null || prefersReducedMotion(),
    );
    container.dataset.glide = '';
  };

  useLayoutEffect(() => {
    const state = own.current;
    const node = box.current;
    if (!state) return;
    const axisChanged = axis !== state.axis;
    if (node === state.node && key === state.key && !axisChanged) return;
    const fresh = node !== state.node || axisChanged;
    state.key = key;
    if (axisChanged) {
      state.axis = axis;
      if (thumb.current) {
        thumb.current.style.width = '';
        thumb.current.style.height = '';
      }
    }
    if (node !== state.node) {
      state.observer?.disconnect();
      state.node = node;
      state.observer = node && typeof ResizeObserver === 'function' ? new ResizeObserver(() => place(true)) : null;
      if (node) state.observer?.observe(node);
    }
    place(fresh);
  });

  useEffect(
    () => () => {
      own.current?.observer?.disconnect();
      own.current?.springs.stop();
    },
    [],
  );

  return { box, thumb };
}
