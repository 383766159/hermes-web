import { useEffect, useState } from 'react';
import { GitBranch, Zap } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Formats remaining prompt-cache TTL into a concise live countdown string. */
export function useCacheCountdown(warmUntil?: number | null): { remainingSec: number; label: string } | null {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    if (!warmUntil || warmUntil <= Date.now() / 1000) return undefined;
    setNowSec(Math.floor(Date.now() / 1000));
    const timer = window.setInterval(() => {
      const next = Math.floor(Date.now() / 1000);
      setNowSec(next);
      if (next >= warmUntil) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [warmUntil]);

  if (!warmUntil || !Number.isFinite(warmUntil)) return null;
  const rem = Math.max(0, Math.floor(warmUntil - nowSec));
  if (rem <= 0) return null;

  if (rem >= 3600) {
    const h = Math.floor(rem / 3600);
    const m = Math.floor((rem % 3600) / 60);
    return { remainingSec: rem, label: m > 0 ? `${h}h ${m}m` : `${h}h` };
  }
  if (rem >= 60) {
    const m = Math.floor(rem / 60);
    const s = rem % 60;
    return { remainingSec: rem, label: rem < 300 ? `${m}m ${String(s).padStart(2, '0')}s` : `${m}m` };
  }
  return { remainingSec: rem, label: `${rem}s` };
}

/** Compact live Prompt Cache badge reusable in Header Island and Inspector. */
export function PromptCachePill({
  warmUntil,
  cacheHitPct,
  compact = false,
  onlyCountdown = false,
  className,
}: {
  warmUntil?: number | null;
  cacheHitPct?: number | null;
  compact?: boolean;
  onlyCountdown?: boolean;
  className?: string;
}) {
  const countdown = useCacheCountdown(warmUntil);
  if (onlyCountdown && !countdown) return null;
  if (!countdown && (cacheHitPct === null || cacheHitPct === undefined)) return null;

  return (
    <span
      title={
        countdown
          ? `Hermes 1.0.0 Prompt Cache 保活窗口剩余 ${countdown.label}${cacheHitPct != null ? ` · 命中率 ${cacheHitPct}%` : ''}`
          : `提示词缓存命中率 ${cacheHitPct}%`
      }
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-[var(--ok-soft)] text-[var(--ok)] font-medium tabular-nums shrink-0',
        compact ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-0.5 text-[11px]',
        className,
      )}
    >
      <Zap className="w-2.5 h-2.5 shrink-0 fill-current opacity-85" />
      {compact ? (
        <span>{countdown ? countdown.label : `${cacheHitPct}%`}</span>
      ) : (
        <span>
          {cacheHitPct != null && countdown
            ? `缓存命中 ${cacheHitPct}% · ${countdown.label}`
            : countdown
              ? `缓存保活 ${countdown.label}`
              : `缓存命中 ${cacheHitPct}%`}
        </span>
      )}
    </span>
  );
}

export interface WorktreeBranchItem {
  path: string;
  branch: string | null;
  repo: string;
  subagent_id: string | null;
  goal: string | null;
}

/** Compact expandable strip showing active Hermes 1.0.0 subagent Git worktree branches. */
export function WorktreeBranchesStrip({ worktrees }: { worktrees: WorktreeBranchItem[] }) {
  const [open, setOpen] = useState(false);
  if (!worktrees.length) return null;

  return (
    <div className="pt-0.5 space-y-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="点击查看当前会话与子智能体使用的 Git 工作树分支"
        className={cn(
          'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium tabular-nums transition-colors cursor-pointer',
          open
            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
        )}
      >
        <GitBranch className="w-3 h-3 shrink-0" />
        <span>{worktrees.length} 个工作树分支</span>
      </button>

      {open && (
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-2 space-y-1 text-[11px]">
          {worktrees.map((wt, i) => (
            <div key={`${wt.path}:${i}`} className="flex items-start justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-[var(--bg-hover)]">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono-code font-medium text-[var(--text-primary)] truncate">
                  <GitBranch className="w-3 h-3 text-[var(--accent)] shrink-0" />
                  <span className="truncate">{wt.branch || 'detached HEAD'}</span>
                </div>
                <div className="text-[10px] font-mono-code text-[var(--text-muted)] truncate">{wt.path}</div>
                {wt.goal && <div className="text-[10.5px] text-[var(--text-secondary)] line-clamp-1 mt-0.5">{wt.goal}</div>}
              </div>
              {wt.subagent_id && (
                <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--accent)] shrink-0">
                  子代理
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
