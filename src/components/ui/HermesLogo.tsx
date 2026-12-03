import { useId } from 'react';
import { cn } from '@/lib/cn';

/**
 * Hermes Brand Mark — Plan B ("流光三翼" Aero Wing Mark).
 * Three golden-ratio luminous aerodynamic wing blades inside a refined slate-indigo squircle.
 * Designed to stay crisp from 16×16 favicon up to 128×128 hero surfaces.
 */
export function HermesLogo({
  size = 24,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `hl-bg-${uid}`;
  const f1Id = `hl-f1-${uid}`;
  const f2Id = `hl-f2-${uid}`;
  const f3Id = `hl-f3-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0 select-none', className)}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e2438" />
          <stop offset="100%" stopColor="#0d101b" />
        </linearGradient>
        <linearGradient id={f1Id} x1="14" y1="32" x2="52" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
        <linearGradient id={f2Id} x1="16" y1="42" x2="48" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="100%" stopColor="#e0f2fe" />
        </linearGradient>
        <linearGradient id={f3Id} x1="20" y1="50" x2="42" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#93c5fd" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke="#93c5fd"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
      {/* Primary upper wing blade */}
      <path
        d="M13.5 31.5C22.5 22 36.5 16.5 50.5 16C46.5 23.5 37.5 30 22.5 33.8C17.8 35 12 33.2 13.5 31.5Z"
        fill={`url(#${f1Id})`}
      />
      {/* Middle wing blade */}
      <path
        d="M18 40.5C26 33.5 37 29.2 47.5 28.8C43.5 35.2 35.5 40.2 24 42.6C20 43.4 16.5 41.8 18 40.5Z"
        fill={`url(#${f2Id})`}
      />
      {/* Lower feather blade */}
      <path
        d="M23.5 48.2C29.5 43.2 36.5 40.4 43 40.2C40 44.8 34.5 48.2 27.2 49.6C24.5 50.1 22.2 49.2 23.5 48.2Z"
        fill={`url(#${f3Id})`}
      />
    </svg>
  );
}
