import { useEffect, useRef, useState } from 'react';
import { useProfiles } from '@/hooks/useGatewayQueries';
import {
  fetchProfileAvatarAsset,
  getBotMeta,
  getCachedAvatarAsset,
  normalizeBotShape,
  resolveProfileColor,
  type BotShape,
} from '@/lib/profiles';
import { prefersReducedMotion } from '@/lib/motion';
import type { ProfileItem } from '@/types/gateway';
import { cn } from '@/lib/cn';

export type BotAvatarState = 'idle' | 'thinking' | 'searching' | 'working' | 'alert' | 'done';

const FIDGETS = ['hop', 'sway', 'stretch', 'look'] as const;

function fnv1a(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Determine semantic mascot state from streaming + active tool names. */
export function resolveBotAvatarState(opts: {
  streaming?: boolean;
  reasoning?: string;
  text?: string;
  activeToolName?: string;
  hasApproval?: boolean;
}): BotAvatarState {
  if (opts.hasApproval) return 'alert';
  if (!opts.streaming) return 'idle';
  const tool = opts.activeToolName ?? '';
  if (tool) {
    if (/search|fetch|browse|web|read|grep|glob|list|memory|recall|skill|inspect/i.test(tool)) {
      return 'searching';
    }
    return 'working';
  }
  if (opts.reasoning && !opts.text) return 'thinking';
  return 'working';
}

/** Compute dark/light eye contrast for hex or hsl() colors. */
function pickEyeColor(fill: string): string {
  const hexMatch = fill.match(/^#([0-9a-f]{6})$/i);
  if (hexMatch) {
    const n = parseInt(hexMatch[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum < 120 ? '#ffffff' : '#18181b';
  }
  const hslMatch = fill.match(/hsl\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%/i);
  if (hslMatch) {
    const h = Number(hslMatch[1]) % 360;
    const l = Number(hslMatch[3]);
    if (l < 48 || (h >= 210 && h <= 295 && l < 60)) return '#ffffff';
    return '#18181b';
  }
  return '#18181b';
}

/** Shared pointer gaze hook for large Hero Bot avatars. */
function useAvatarGaze(ref: React.RefObject<HTMLSpanElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    let frame = 0;
    let pt: { x: number; y: number } | null = null;

    const place = () => {
      frame = 0;
      const node = ref.current;
      if (!node || !pt || prefersReducedMotion()) return;
      const rect = node.getBoundingClientRect();
      if (rect.width === 0) return;
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      node.style.setProperty('--hb-gx', clamp((pt.x - rect.left - rect.width / 2) / 180).toFixed(2));
      node.style.setProperty('--hb-gy', clamp((pt.y - rect.top - rect.height / 2) / 180).toFixed(2));
    };

    const onMove = (e: PointerEvent) => {
      if (prefersReducedMotion()) return;
      pt = { x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(place);
    };

    const onLeave = () => {
      pt = null;
      ref.current?.style.setProperty('--hb-gx', '0');
      ref.current?.style.setProperty('--hb-gy', '0');
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      ref.current?.style.removeProperty('--hb-gx');
      ref.current?.style.removeProperty('--hb-gy');
    };
  }, [ref, enabled]);
}

/** Short elastic landing squash whenever a Bot finishes an active run. */
function useSettledBounce(state: BotAvatarState, key: string): boolean {
  const prev = useRef<{ state: BotAvatarState; key: string }>({ state, key });
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    const was = prev.current;
    prev.current = { state, key };
    if (was.key !== key || state !== 'idle') {
      setSettled(false);
      return undefined;
    }
    if (was.state === 'idle' || was.state === 'done' || was.state === 'alert') {
      return undefined;
    }
    setSettled(true);
    const timer = window.setTimeout(() => setSettled(false), 1650);
    return () => clearTimeout(timer);
  }, [state, key]);

  return settled;
}

export function BotShapeSvg({
  shape,
  fill,
  size = 24,
  className,
}: {
  shape: BotShape;
  fill: string;
  size?: number;
  className?: string;
}) {
  const eye = pickEyeColor(fill);

  // Fine-tuned vertical eye center for shapes whose visual center shifts slightly
  const eyeY = shape === 'triangle' ? 18 : shape === 'drop' ? 17.5 : shape === 'cloud' ? 16.2 : 13.8;
  const eyeLeft = shape === 'triangle' ? 11.4 : shape === 'drop' ? 11.5 : 11;
  const eyeRight = shape === 'triangle' ? 16.6 : shape === 'drop' ? 16.5 : 17;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      className={cn('shrink-0 select-none', className)}
      aria-hidden="true"
    >
      <g className="hb-b">
        {shape === 'sun' && (
          <path
            d="M14 2.2l2.3 2.5 3.3-.7.9 3.2 3.1 1.2-1 3.2 2.1 2.6-2.1 2.6 1 3.2-3.1 1.2-.9 3.2-3.3-.7L14 25.8l-2.3-2.5-3.3.7-.9-3.2-3.1-1.2 1-3.2-2.1-2.6 2.1-2.6-1-3.2 3.1-1.2.9-3.2 3.3.7L14 2.2Z"
            fill={fill}
          />
        )}
        {shape === 'circle' && <circle cx="14" cy="14" r="11.2" fill={fill} />}
        {shape === 'blob' && (
          <path
            d="M15.2 3.2c3.5.2 6.8 2.2 8.2 5.4 1.5 3.3 1.4 7.4-.9 10.6-2.2 3.1-6.1 5.1-10 4.6-4-.5-7.6-2.9-8.7-6.7-1.1-3.7.4-7.8 3.2-10.4 2.3-2.2 5-3.7 8.2-3.5Z"
            fill={fill}
          />
        )}
        {shape === 'squircle' && <rect x="3" y="3" width="22" height="22" rx="6.5" fill={fill} />}
        {shape === 'pill' && <rect x="2.2" y="5.5" width="23.6" height="17" rx="8.5" fill={fill} />}
        {shape === 'triangle' && (
          <path
            d="M12.2 4.6a2.1 2.1 0 0 1 3.6 0l8.7 15.2a2.1 2.1 0 0 1-1.8 3.1H5.3a2.1 2.1 0 0 1-1.8-3.1l8.7-15.2Z"
            fill={fill}
          />
        )}
        {shape === 'hexagon' && (
          <path
            d="M12.7 3.2a2.6 2.6 0 0 1 2.6 0l7.4 4.3a2.6 2.6 0 0 1 1.3 2.25v8.5a2.6 2.6 0 0 1-1.3 2.25l-7.4 4.3a2.6 2.6 0 0 1-2.6 0l-7.4-4.3A2.6 2.6 0 0 1 4 18.25v-8.5A2.6 2.6 0 0 1 5.3 7.5l7.4-4.3Z"
            fill={fill}
          />
        )}
        {shape === 'cloud' && (
          <path
            d="M8.2 22.6h11.8a5.2 5.2 0 0 0 1.4-10.2A6.6 6.6 0 0 0 8.8 10.6a4.9 4.9 0 0 0-.6 12Z"
            fill={fill}
          />
        )}
        {shape === 'drop' && (
          <path
            d="M14 2.8c.7 0 8.8 9.2 8.8 14.4a8.8 8.8 0 0 1-17.6 0C5.2 12 13.3 2.8 14 2.8Z"
            fill={fill}
          />
        )}

        {/* Expressive eyes with gaze, blink & petting happy-arc layers */}
        <g className="hb-gaze">
          <g className="hb-eyes">
            <ellipse className="hb-eye" cx={eyeLeft} cy={eyeY} rx="1.35" ry="1.85" fill={eye} />
            <ellipse className="hb-eye" cx={eyeRight} cy={eyeY} rx="1.35" ry="1.85" fill={eye} />
            <path
              className="hb-eye-happy"
              d={`M${eyeLeft - 1.5} ${eyeY + 0.5} Q${eyeLeft} ${eyeY - 1.5} ${eyeLeft + 1.5} ${eyeY + 0.5}`}
              fill="none"
              stroke={eye}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              className="hb-eye-happy"
              d={`M${eyeRight - 1.5} ${eyeY + 0.5} Q${eyeRight} ${eyeY - 1.5} ${eyeRight + 1.5} ${eyeY + 0.5}`}
              fill="none"
              stroke={eye}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>
        </g>
      </g>
    </svg>
  );
}

export function BotAvatar({
  name,
  profile,
  shape: overrideShape,
  color: overrideColor,
  image: overrideImage,
  size = 24,
  state = 'idle',
  live = false,
  gaze = false,
  pokeable = false,
  pettable = false,
  badge = null,
  className,
}: {
  name: string;
  profile?: ProfileItem | null;
  shape?: BotShape;
  color?: string | null;
  image?: string | null;
  size?: number;
  state?: BotAvatarState;
  live?: boolean;
  gaze?: boolean;
  pokeable?: boolean;
  pettable?: boolean;
  badge?: 'working' | 'alert' | null;
  className?: string;
}) {
  const { data: profiles = [] } = useProfiles();
  const resolvedProfile = profile ?? profiles.find((p) => p.name === name);
  const meta = getBotMeta(resolvedProfile);

  const wantsPhoto = overrideImage !== undefined ? Boolean(overrideImage) : meta?.imageKind === 'photo';
  const [fetchedPhoto, setFetchedPhoto] = useState<string | null>(() =>
    wantsPhoto && overrideImage === undefined ? getCachedAvatarAsset(name) ?? null : null,
  );
  const [poked, setPoked] = useState(false);
  const markRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (overrideImage !== undefined || !wantsPhoto || !name) {
      return;
    }
    const cached = getCachedAvatarAsset(name);
    if (cached !== undefined) {
      setFetchedPhoto(cached);
      return;
    }
    let alive = true;
    void fetchProfileAvatarAsset(name).then((url) => {
      if (alive) setFetchedPhoto(url);
    });
    return () => {
      alive = false;
    };
  }, [name, wantsPhoto, overrideImage]);

  const effectiveImage = overrideImage !== undefined ? overrideImage : wantsPhoto ? fetchedPhoto : null;
  const settled = useSettledBounce(state, name);
  const displayState: BotAvatarState = settled ? 'done' : state;

  useAvatarGaze(markRef, Boolean(gaze && !effectiveImage));

  const seed = fnv1a(name || 'default');
  const fidget = live ? FIDGETS[seed % FIDGETS.length] : undefined;
  const blinkDelay = live ? `${-(seed % 5200) / 1000}s` : undefined;
  const fidgetDelay = live ? `${-(fnv1a(`${name}:fidget`) % 9200) / 1000}s` : undefined;

  const shape = overrideShape ?? normalizeBotShape(meta?.shape, name || 'default');
  const fill =
    overrideColor !== undefined
      ? resolveProfileColor(name || 'default', overrideColor)
      : resolveProfileColor(name || 'default', typeof meta?.color === 'string' ? meta.color : null);

  const handleClick = pokeable
    ? (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!prefersReducedMotion()) setPoked(true);
      }
    : undefined;

  return (
    <span
      ref={markRef}
      className={cn('hb-mark', poked && 'hb-mark-poke', className)}
      data-shape={effectiveImage ? 'image' : shape}
      data-state={displayState}
      data-live={live ? '' : undefined}
      data-fidget={fidget}
      data-gaze={gaze && !effectiveImage ? '' : undefined}
      data-poke={pokeable ? '' : undefined}
      data-pet={pettable ? '' : undefined}
      onClick={handleClick}
      onAnimationEnd={
        poked
          ? (e) => {
              if (e.animationName.startsWith('hb-poke')) setPoked(false);
            }
          : undefined
      }
      style={
        {
          width: size,
          height: size,
          ...(blinkDelay ? { '--hb-delay': blinkDelay } : {}),
          ...(fidgetDelay ? { '--hb-fidget-delay': fidgetDelay } : {}),
        } as React.CSSProperties
      }
    >
      {effectiveImage ? (
        <img
          src={effectiveImage}
          alt={name}
          width={size}
          height={size}
          draggable={false}
          style={{ width: size, height: size }}
          className="hb-mark-img block shrink-0 rounded-[26%] object-cover select-none border border-[var(--border-subtle)]"
        />
      ) : (
        <BotShapeSvg shape={shape} fill={fill} size={size} />
      )}

      {badge === 'working' && (
        <span
          aria-label="运行中"
          className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-sidebar)]"
        />
      )}
      {badge === 'alert' && (
        <span
          aria-label="等待审批"
          className="absolute -right-1 -bottom-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white ring-2 ring-[var(--bg-sidebar)]"
        >
          ?
        </span>
      )}
    </span>
  );
}

/** Cluster seat layout matching DS-Bot: 1 centered, 2 diagonal, 3 triangle, 4 grid. */
function clusterSeats(count: number, frame: number): Array<[number, number, number]> {
  if (count <= 1) return [[0, 0, frame]];
  if (count === 2) return [[0, 0, (frame * 2) / 3], [frame / 3, frame / 3, (frame * 2) / 3]];
  if (count === 3) {
    const s = (frame * 5) / 9;
    const rest = frame - s;
    return [
      [rest / 2, 0, s],
      [0, rest, s],
      [rest, rest, s],
    ];
  }
  const half = frame / 2;
  return [
    [0, 0, half],
    [half, 0, half],
    [0, half, half],
    [half, half, half],
  ];
}

/** Multi-Bot clustered avatar for Group Rooms (diagonal / triangle / 2×2 grid with radial cutout rings). */
export function RoomAvatar({
  members,
  fallbackName = 'group',
  size = 26,
  className,
}: {
  members: string[];
  fallbackName?: string;
  size?: number;
  className?: string;
}) {
  const unique = Array.from(new Set(members.filter(Boolean)));
  if (unique.length === 0) {
    return <BotAvatar name={fallbackName} size={size} className={className} />;
  }
  if (unique.length === 1) {
    return <BotAvatar name={unique[0]} size={size} className={className} />;
  }

  const shownCount = Math.min(unique.length, 4);
  const overflow = unique.length > 4 ? unique.length - 3 : 0;
  const seats = clusterSeats(shownCount, size);
  const gap = size / 14;
  const rings = seats.map(([x, y, s]) => ({ cx: x + s / 2, cy: y + s / 2, r: s * 0.48 + gap }));

  return (
    <span
      className={cn('relative inline-block shrink-0 leading-none select-none', className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {seats.map(([x, y, s], index) => {
        const holes = rings
          .slice(index + 1)
          .filter((ring) => Math.hypot(ring.cx - x - s / 2, ring.cy - y - s / 2) < ring.r + s * 0.46)
          .map(
            (ring) =>
              `radial-gradient(circle at ${ring.cx - x}px ${ring.cy - y}px, transparent ${ring.r}px, #000 ${ring.r + 0.5}px)`,
          );
        const seatStyle: React.CSSProperties = {
          position: 'absolute',
          left: x,
          top: y,
          width: s,
          height: s,
          ...(holes.length > 0
            ? {
                WebkitMaskImage: holes.join(','),
                maskImage: holes.join(','),
                WebkitMaskComposite: 'source-in',
                maskComposite: 'intersect',
              }
            : {}),
        };

        if (overflow > 0 && index === 3) {
          return (
            <span
              key="more"
              style={{
                ...seatStyle,
                fontSize: Math.max(8, Math.round(s * 0.42)),
              }}
              className="inline-flex items-center justify-center rounded-full bg-[var(--bg-active)] font-semibold text-[var(--text-secondary)] tabular-nums"
            >
              +{overflow}
            </span>
          );
        }

        const memberName = unique[index];
        return (
          <span key={memberName} style={seatStyle}>
            <BotAvatar name={memberName} size={s} />
          </span>
        );
      })}
    </span>
  );
}

/** Staggered overlapping circular avatar pile for Group Room hero headers. */
export function MemberPile({
  members,
  size = 34,
  className,
}: {
  members: string[];
  size?: number;
  className?: string;
}) {
  const unique = Array.from(new Set(members.filter(Boolean)));
  const shown = unique.length > 4 ? unique.slice(0, 3) : unique;
  const more = unique.length - shown.length;

  return (
    <span className={cn('inline-flex items-center leading-none', className)} aria-hidden="true">
      {shown.map((name, idx) => (
        <span
          key={name}
          style={{ width: size, height: size, marginLeft: idx > 0 ? -Math.round(size * 0.24) : 0 }}
          className="inline-flex items-center justify-center rounded-full bg-[var(--bg-canvas)] ring-2 ring-[var(--bg-canvas)]"
        >
          <BotAvatar name={name} size={Math.round(size * 0.84)} live />
        </span>
      ))}
      {more > 0 && (
        <span
          style={{ width: size, height: size, marginLeft: -Math.round(size * 0.24) }}
          className="inline-flex items-center justify-center rounded-full bg-[var(--bg-surface-2)] ring-2 ring-[var(--bg-canvas)] text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums"
        >
          +{more}
        </span>
      )}
    </span>
  );
}
