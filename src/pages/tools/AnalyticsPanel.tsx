import { useMemo, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { useAnalyticsUsage, useProfiles } from '@/hooks/useGatewayQueries';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { apiGet, withProfile } from '@/lib/api';
import { formatCompactNumber } from '@/lib/format';
import { useGlide } from '@/lib/motion';
import { getProfileDisplayName } from '@/lib/profiles';
import type { AnalyticsUsageResponse, ProfileItem } from '@/types/gateway';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/EmptyState';
import { cn } from '@/lib/cn';

const MODEL_COLORS = [
  '#2563eb',
  '#d97757',
  '#16a34a',
  '#8b5cf6',
  '#0284c7',
  '#e11d48',
  '#ca8a04',
  '#0891b2',
];

function niceTop(max: number): number {
  if (!(max > 0)) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  const found = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
    .map((s) => s * step)
    .find((v) => v >= max);
  return found ?? max;
}

function pctOf(part: number, whole: number): number {
  if (!(whole > 0) || !(part > 0)) return 0;
  return Math.round((part / whole) * 100);
}

function ModelGlyph({ name, color }: { name: string; color: string }) {
  const ch = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? 'M').toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold shrink-0"
      style={{
        background: `color-mix(in srgb, ${color} 16%, var(--bg-surface))`,
        color,
      }}
    >
      {ch}
    </span>
  );
}

interface DailyBar {
  day: string;
  fullDay: string;
  input: number;
  output: number;
  cacheRead: number;
  reasoning: number;
  total: number;
  sessions: number;
  apiCalls: number;
}

export function AnalyticsPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const connected = useAuthStore((s) => Boolean(s.connection));
  const { data: profiles = [] } = useProfiles();

  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [scope, setScope] = useState<'all' | 'single'>('all');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);

  const rangeGlide = useGlide(`${days}`);
  const scopeGlide = useGlide(`${scope}`);

  // Single profile usage
  const singleQuery = useAnalyticsUsage(days, activeProfile);

  // All-profiles usage when scope === 'all'
  const allQueries = useQueries({
    queries: profiles.map((p) => ({
      queryKey: ['analytics-usage', days, p.name],
      queryFn: () => apiGet<AnalyticsUsageResponse>(withProfile(`/api/analytics/usage?days=${days}`, p.name)),
      enabled: connected && scope === 'all',
      staleTime: 45_000,
    })),
  });

  const isLoading =
    scope === 'single'
      ? singleQuery.isLoading && !singleQuery.data
      : allQueries.every((q) => q.isLoading && !q.data);
  const isFetching =
    scope === 'single' ? singleQuery.isFetching : allQueries.some((q) => q.isFetching);

  const handleRefresh = () => {
    if (scope === 'single') {
      void singleQuery.refetch();
    } else {
      allQueries.forEach((q) => void q.refetch());
    }
  };

  // Normalize & aggregate datasets
  const aggregated = useMemo(() => {
    const datasets: Array<{ profile: ProfileItem; data?: AnalyticsUsageResponse }> =
      scope === 'single'
        ? [
            {
              profile: profiles.find((p) => p.name === activeProfile) ?? { name: activeProfile },
              data: singleQuery.data,
            },
          ]
        : profiles.map((p, idx) => ({ profile: p, data: allQueries[idx]?.data }));

    let input = 0;
    let output = 0;
    let cacheRead = 0;
    let reasoning = 0;
    let sessions = 0;
    let apiCalls = 0;

    const dailyMap = new Map<string, DailyBar>();
    const modelMap = new Map<
      string,
      { model: string; input: number; output: number; cacheRead: number; total: number; apiCalls: number }
    >();
    const toolMap = new Map<string, { name: string; calls: number; errors: number }>();
    const botRows: Array<{ profile: ProfileItem; total: number; output: number; cacheRead: number; calls: number }> = [];

    for (const { profile, data } of datasets) {
      if (!data) continue;
      const t = data.totals ?? {};
      const daily = data.daily ?? [];
      const sumField = (
        key: 'input_tokens' | 'output_tokens' | 'cache_read_tokens' | 'reasoning_tokens' | 'sessions' | 'api_calls',
      ) => daily.reduce((acc, row) => acc + Number((row as any)[key] ?? 0), 0);

      const pInput = Number(t.total_input ?? t.input_tokens ?? sumField('input_tokens'));
      const pOutput = Number(t.total_output ?? t.output_tokens ?? sumField('output_tokens'));
      const pCache = Number(t.total_cache_read ?? sumField('cache_read_tokens'));
      const pReasoning = Number(t.total_reasoning ?? sumField('reasoning_tokens'));
      const pSessions = Number(t.total_sessions ?? sumField('sessions'));
      const pCalls = Number(t.total_api_calls ?? sumField('api_calls'));

      input += pInput;
      output += pOutput;
      cacheRead += pCache;
      reasoning += pReasoning;
      sessions += pSessions;
      apiCalls += pCalls;

      botRows.push({
        profile,
        total: pInput + pOutput + pCache,
        output: pOutput,
        cacheRead: pCache,
        calls: pCalls,
      });

      for (const row of daily) {
        const fullDay = String(row.day || row.date || '');
        if (!fullDay) continue;
        const rIn = Number(row.input_tokens ?? 0);
        const rOut = Number(row.output_tokens ?? 0);
        const rCache = Number(row.cache_read_tokens ?? 0);
        const rReason = Number(row.reasoning_tokens ?? 0);
        const rSess = Number(row.sessions ?? 0);
        const rCalls = Number(row.api_calls ?? 0);
        const prev = dailyMap.get(fullDay);
        if (prev) {
          prev.input += rIn;
          prev.output += rOut;
          prev.cacheRead += rCache;
          prev.reasoning += rReason;
          prev.total = prev.input + prev.output + prev.cacheRead;
          prev.sessions += rSess;
          prev.apiCalls += rCalls;
        } else {
          dailyMap.set(fullDay, {
            day: fullDay.slice(5) || fullDay,
            fullDay,
            input: rIn,
            output: rOut,
            cacheRead: rCache,
            reasoning: rReason,
            total: rIn + rOut + rCache,
            sessions: rSess,
            apiCalls: rCalls,
          });
        }
      }

      for (const row of data.by_model ?? []) {
        const name = String(row.model || (row as any).name || '未知模型');
        const mIn = Number(row.input_tokens ?? 0);
        const mOut = Number(row.output_tokens ?? 0);
        const mCache = Number(row.cache_read_tokens ?? 0);
        const mCalls = Number(row.api_calls ?? 0);
        const mTotal = Math.max(Number(row.total_tokens ?? 0), mIn + mOut + mCache);
        const prev = modelMap.get(name);
        if (prev) {
          prev.input += mIn;
          prev.output += mOut;
          prev.cacheRead += mCache;
          prev.total += mTotal;
          prev.apiCalls += mCalls;
        } else {
          modelMap.set(name, {
            model: name,
            input: mIn,
            output: mOut,
            cacheRead: mCache,
            total: mTotal,
            apiCalls: mCalls,
          });
        }
      }

      for (const row of data.by_tool ?? []) {
        const name = String(row.name || row.tool || row.tool_name || 'unknown');
        const calls = Number(row.calls ?? row.count ?? 0);
        const errors = Number(row.errors ?? 0);
        const prev = toolMap.get(name);
        if (prev) {
          prev.calls += calls;
          prev.errors += errors;
        } else {
          toolMap.set(name, { name, calls, errors });
        }
      }
    }

    const dailyRows = Array.from(dailyMap.values()).sort((a, b) => a.fullDay.localeCompare(b.fullDay));
    const modelRows = Array.from(modelMap.values()).sort((a, b) => b.total - a.total);
    const toolRows = Array.from(toolMap.values()).sort((a, b) => b.calls - a.calls);
    botRows.sort((a, b) => b.total - a.total);

    const totalTokens = input + output + cacheRead;
    const cacheHitRate = pctOf(cacheRead, input + cacheRead);

    return {
      totals: { input, output, cacheRead, reasoning, sessions, apiCalls, totalTokens, cacheHitRate },
      dailyRows,
      modelRows,
      toolRows,
      botRows,
    };
  }, [scope, profiles, activeProfile, singleQuery.data, allQueries]);

  const { totals, dailyRows, modelRows, toolRows, botRows } = aggregated;
  const chartTop = niceTop(Math.max(0, ...dailyRows.map((d) => d.total)));
  const labelStride = dailyRows.length > 45 ? 10 : dailyRows.length > 16 ? 5 : 1;
  const hoveredBar = hoverIdx !== null ? dailyRows[hoverIdx] : null;
  const modelWhole = modelRows.reduce((s, m) => s + m.total, 0) || 1;
  const botWhole = botRows.reduce((s, b) => s + b.total, 0) || 1;

  const content = (
    <div className={cn('space-y-5', embedded ? 'max-w-4xl' : 'mx-auto max-w-5xl')}>
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">用量分析</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {scope === 'all' ? `全部 ${profiles.length || 1} 位智能体汇总` : `智能体 @${activeProfile}`} · 近 {days} 天真实消耗
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Scope Glide Pill */}
          {profiles.length > 1 && (
            <div
              ref={scopeGlide.box}
              className="hb-glide-box inline-flex items-center rounded-xl bg-[var(--bg-surface-2)] p-0.5 text-xs"
              role="group"
              aria-label="统计范围"
            >
              <span ref={scopeGlide.thumb} className="hb-glide-thumb rounded-[10px]" aria-hidden="true" />
              {[
                { id: 'all' as const, label: '全部智能体' },
                { id: 'single' as const, label: '当前档案' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={scope === opt.id}
                  onClick={() => setScope(opt.id)}
                  className={cn(
                    'relative z-10 rounded-[10px] px-2.5 py-1 font-medium transition-colors cursor-pointer',
                    scope === opt.id ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Time Range Glide Pill */}
          <div
            ref={rangeGlide.box}
            className="hb-glide-box inline-flex items-center rounded-xl bg-[var(--bg-surface-2)] p-0.5 text-xs"
            role="group"
            aria-label="时间范围"
          >
            <span ref={rangeGlide.thumb} className="hb-glide-thumb rounded-[10px]" aria-hidden="true" />
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => setDays(d)}
                className={cn(
                  'relative z-10 rounded-[10px] px-2.5 py-1 font-medium transition-colors cursor-pointer',
                  days === d ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                )}
              >
                {d} 天
              </button>
            ))}
          </div>

          <Button variant="ghost" size="icon" onClick={handleRefresh} title="刷新统计">
            <RefreshCw className={cn('w-3.5 h-3.5', isFetching && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* 4-Column Lightly Divided Big-Number KPI Strip (DS-Bot .bt-us-stats) */}
      {isLoading ? (
        <Skeleton className="h-24 w-full rounded-2xl" />
      ) : (
        <section
          aria-label="核心用量指标"
          className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
        >
          <div className="p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">近 {days} 天总消耗</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {formatCompactNumber(totals.totalTokens)}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">tokens</span>
            </div>
            <div className="mt-1 text-[10.5px] text-[var(--text-muted)] tabular-nums">
              输入 {formatCompactNumber(totals.input)} · 缓存 {formatCompactNumber(totals.cacheRead)}
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">缓存命中率</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span
                className={cn(
                  'text-2xl font-bold tracking-tight tabular-nums',
                  totals.cacheHitRate >= 50 ? 'text-[var(--ok)]' : 'text-[var(--text-primary)]',
                )}
              >
                {totals.cacheHitRate}%
              </span>
            </div>
            <div className="mt-1 text-[10.5px] text-[var(--text-muted)] tabular-nums">
              已省 {formatCompactNumber(totals.cacheRead)} 读取
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">输出 Token</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {formatCompactNumber(totals.output)}
              </span>
            </div>
            <div className="mt-1 text-[10.5px] text-[var(--text-muted)] tabular-nums">
              {totals.reasoning > 0 ? `含推理 ${formatCompactNumber(totals.reasoning)}` : '模型回复生成总量'}
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">API 调用</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {totals.apiCalls.toLocaleString()}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">次</span>
            </div>
            <div className="mt-1 text-[10.5px] text-[var(--text-muted)] tabular-nums">
              共 {totals.sessions.toLocaleString()} 段会话
            </div>
          </div>
        </section>
      )}

      {/* Stacked Rounded Bar Chart (DS-Bot .bt-us-chart) */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-baseline gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Token 每日消耗趋势</h3>
            <span className="text-[11px] text-[var(--text-muted)]">按天堆叠</span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[var(--accent)]" /> 输出
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[var(--accent)] opacity-75" /> 输入
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[var(--accent)] opacity-40" /> 缓存命中
            </span>
          </div>
        </div>

        {dailyRows.length === 0 ? (
          <div className="py-14 text-center text-xs text-[var(--text-muted)]">该周期内暂无每日用量记录</div>
        ) : (
          <div>
            <div
              className="relative h-48 pl-11 pr-1"
              onMouseLeave={() => setHoverIdx(null)}
            >
              {/* Horizontal Guide Lines */}
              {[1, 0.5, 0].map((lvl) => (
                <div
                  key={lvl}
                  style={{ bottom: `${lvl * 100}%` }}
                  className="pointer-events-none absolute inset-x-0 flex items-center"
                >
                  <span className="w-10 pr-2 text-right text-[10px] tabular-nums text-[var(--text-muted)]">
                    {lvl === 0 ? '0' : formatCompactNumber(chartTop * lvl)}
                  </span>
                  <span
                    className={cn(
                      'flex-1 border-t',
                      lvl === 0 ? 'border-[var(--border-strong)]/40' : 'border-dashed border-[var(--border-subtle)]',
                    )}
                  />
                </div>
              ))}

              {/* Stacked Bar Columns */}
              <div className="relative z-10 flex h-full items-end gap-1 sm:gap-1.5">
                {dailyRows.map((bar, idx) => {
                  const pct = bar.total > 0 ? Math.max(3, (bar.total / chartTop) * 100) : 0;
                  const dimmed = hoverIdx !== null && hoverIdx !== idx;
                  return (
                    <div
                      key={bar.fullDay}
                      onMouseEnter={() => setHoverIdx(idx)}
                      className={cn(
                        'flex-1 h-full flex items-end justify-center cursor-pointer transition-opacity duration-150',
                        dimmed && 'opacity-35',
                      )}
                    >
                      {bar.total > 0 ? (
                        <div
                          style={{ height: `${pct}%` }}
                          className="w-full max-w-[26px] flex flex-col gap-[1.5px] overflow-hidden rounded-t-md"
                        >
                          {bar.cacheRead > 0 && (
                            <span
                              style={{ flexGrow: bar.cacheRead }}
                              className="w-full bg-[var(--accent)] opacity-40 rounded-t-[2px]"
                            />
                          )}
                          {bar.input > 0 && (
                            <span
                              style={{ flexGrow: bar.input }}
                              className="w-full bg-[var(--accent)] opacity-75"
                            />
                          )}
                          {bar.output > 0 && (
                            <span
                              style={{ flexGrow: bar.output }}
                              className="w-full bg-[var(--accent)]"
                            />
                          )}
                        </div>
                      ) : (
                        <span className="h-[2px] w-full max-w-[26px] rounded-full bg-[var(--bg-surface-2)]" />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Hover Floating Tooltip */}
              {hoveredBar && hoverIdx !== null && (
                <div
                  style={
                    hoverIdx >= dailyRows.length / 2
                      ? { right: `calc(${((dailyRows.length - hoverIdx) / dailyRows.length) * 100}% + 10px)` }
                      : { left: `calc(${((hoverIdx + 1) / dailyRows.length) * 100}% + 48px)` }
                  }
                  className="pointer-events-none absolute top-2 z-20 min-w-[168px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[11px] shadow-[var(--shadow-float)]"
                >
                  <div className="font-semibold text-[var(--text-primary)] tabular-nums">{hoveredBar.fullDay}</div>
                  <div className="mt-0.5 text-xs font-bold tabular-nums text-[var(--accent)]">
                    {hoveredBar.total.toLocaleString()} tokens
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[10.5px] text-[var(--text-secondary)] tabular-nums">
                    <div className="flex justify-between gap-3">
                      <span>输出</span>
                      <span className="font-medium text-[var(--text-primary)]">{formatCompactNumber(hoveredBar.output)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span>输入</span>
                      <span className="font-medium text-[var(--text-primary)]">{formatCompactNumber(hoveredBar.input)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span>缓存命中</span>
                      <span className="font-medium text-[var(--text-primary)]">{formatCompactNumber(hoveredBar.cacheRead)}</span>
                    </div>
                    <div className="flex justify-between gap-3 pt-0.5 border-t border-[var(--border-subtle)]">
                      <span>会话 / 调用</span>
                      <span>{hoveredBar.sessions} / {hoveredBar.apiCalls}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* X-Axis Day Ticks */}
            <div className="mt-2 flex pl-11 pr-1 text-[10px] tabular-nums text-[var(--text-muted)]">
              {dailyRows.map((bar, idx) => {
                const isLast = idx === dailyRows.length - 1;
                const show = isLast || (dailyRows.length - 1 - idx) % labelStride === 0;
                return (
                  <span
                    key={bar.fullDay}
                    className={cn(
                      'flex-1 text-center truncate',
                      isLast && 'font-semibold text-[var(--text-primary)]',
                    )}
                  >
                    {show ? bar.day : ''}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Ranked Progress Bar Cards: By Bot (or Tools) + By Model */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Card: By Bot (when All) or Top Tools (when Single) */}
        {scope === 'all' && botRows.length > 0 ? (
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="flex items-baseline justify-between mb-3.5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">按智能体排行</h3>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{botRows.length} 位</span>
            </div>
            <div className="space-y-3">
              {botRows.map((b) => {
                const share = pctOf(b.total, botWhole);
                const barW = b.total > 0 ? Math.max(2, (b.total / botWhole) * 100) : 0;
                return (
                  <div key={b.profile.name} className="flex items-center gap-2.5">
                    <BotAvatar name={b.profile.name} profile={b.profile} size={26} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {getProfileDisplayName(b.profile)}
                        </span>
                        <span className="shrink-0 tabular-nums text-[var(--text-primary)] font-semibold">
                          {formatCompactNumber(b.total)}
                          <span className="ml-1.5 text-[10.5px] font-normal text-[var(--text-muted)]">{share}%</span>
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                        <div
                          style={{ width: `${barW}%` }}
                          className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="flex items-baseline justify-between mb-3.5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">高频工具调用</h3>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{toolRows.length} 类</span>
            </div>
            {toolRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">暂无工具调用统计</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {toolRows.slice(0, 18).map((t) => (
                  <span
                    key={t.name}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs font-mono-code"
                  >
                    <span className="text-[var(--text-primary)]">{t.name}</span>
                    <span className="text-[var(--text-muted)] tabular-nums">{t.calls}</span>
                  </span>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Right Card: By Model Ranked Progress Bars */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
          <div className="flex items-baseline justify-between mb-3.5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">按模型排行</h3>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{modelRows.length} 个模型</span>
          </div>
          {modelRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">暂无模型消耗统计</div>
          ) : (
            <div className="space-y-3">
              {modelRows.slice(0, 8).map((m, idx) => {
                const color = MODEL_COLORS[idx % MODEL_COLORS.length];
                const share = pctOf(m.total, modelWhole);
                const barW = m.total > 0 ? Math.max(2, (m.total / modelWhole) * 100) : 0;
                return (
                  <div
                    key={m.model}
                    title={`输入 ${formatCompactNumber(m.input)} · 输出 ${formatCompactNumber(m.output)} · 缓存 ${formatCompactNumber(m.cacheRead)} · ${m.apiCalls} 次`}
                    className="flex items-center gap-2.5"
                  >
                    <ModelGlyph name={m.model} color={color} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-[var(--text-primary)]">{m.model}</span>
                        <span className="shrink-0 tabular-nums text-[var(--text-primary)] font-semibold">
                          {formatCompactNumber(m.total)}
                          <span className="ml-1.5 text-[10.5px] font-normal text-[var(--text-muted)]">{share}%</span>
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                        <div
                          style={{ width: `${barW}%`, background: color }}
                          className="h-full rounded-full transition-all duration-500"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Collapsible Daily Ledger */}
      {dailyRows.length > 0 && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <button
            type="button"
            onClick={() => setLedgerOpen((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <span>每日原始明细（{dailyRows.length} 天）</span>
            <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', ledgerOpen && 'rotate-180')} />
          </button>
          {ledgerOpen && (
            <div className="max-h-64 overflow-y-auto border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] px-4 text-xs">
              {[...dailyRows].reverse().map((r) => (
                <div key={r.fullDay} className="flex items-center justify-between py-2 gap-3 tabular-nums">
                  <span className="font-medium text-[var(--text-primary)]">{r.fullDay}</span>
                  <span className="text-[var(--text-secondary)]">
                    入 {formatCompactNumber(r.input)} · 出 {formatCompactNumber(r.output)} · 缓存 {formatCompactNumber(r.cacheRead)} · {r.apiCalls} 次
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );

  if (embedded) return content;

  return <div className="h-full overflow-y-auto px-6 sm:px-8 py-6">{content}</div>;
}
