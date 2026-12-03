import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  ChevronRight,
  Clock,
  Cpu,
  Plus,
  Radio,
  Sparkles,
  SunMoon,
} from 'lucide-react';
import {
  useAnalyticsUsage,
  useGatewayStatus,
  useGroupRooms,
  useModelOptions,
  useProfiles,
} from '@/hooks/useGatewayQueries';
import { apiGet, withProfile } from '@/lib/api';
import { asList, formatCompactNumber } from '@/lib/format';
import { getProfileDisplayName } from '@/lib/profiles';
import { useUiStore, type SettingsSectionId, type ThemePalette } from '@/stores/uiStore';
import type { ModelInfo } from '@/types/gateway';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { Skeleton } from '@/components/ui/EmptyState';
import { cn } from '@/lib/cn';

const PALETTE_META: Record<
  ThemePalette,
  { label: string; lightBg: string; lightAccent: string; darkBg: string; darkAccent: string }
> = {
  default: { label: '默认清白', lightBg: '#ffffff', lightAccent: '#2563eb', darkBg: '#121214', darkAccent: '#60a5fa' },
  paper: { label: '暖纸 Paper', lightBg: '#faf9f5', lightAccent: '#d97757', darkBg: '#1f1e1b', darkAccent: '#e08a6d' },
  mono: { label: '极简 Mono', lightBg: '#ffffff', lightAccent: '#18181b', darkBg: '#0f0f0f', darkAccent: '#f4f4f5' },
  moonlight: { label: '静谧 Moonlight', lightBg: '#f7f9fc', lightAccent: '#1e86ff', darkBg: '#0b1020', darkAccent: '#4f9dff' },
};

const MOTION_LABEL = {
  quiet: '精简动效',
  normal: '标准动效',
  lively: '灵动动效',
} as const;

export function OverviewSettingsPanel() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const setSettingsScope = useUiStore((s) => s.setSettingsScope);
  const setSection = useUiStore((s) => s.setSettingsSection);
  const palette = useUiStore((s) => s.palette);
  const chatLayout = useUiStore((s) => s.chatLayout);
  const motionLevel = useUiStore((s) => s.motionLevel);

  const { data: profiles = [], isLoading: profilesLoading } = useProfiles();
  const { data: groups = [] } = useGroupRooms();
  const { data: gateway } = useGatewayStatus();
  const { data: modelOptions } = useModelOptions(activeProfile, false);
  const { data: weekUsage } = useAnalyticsUsage(7, activeProfile);

  // Parallel model-info lookup for each Bot so the Team grid displays every Bot's active model
  const botModelQueries = useQueries({
    queries: profiles.map((p) => ({
      queryKey: ['model-info', p.name],
      queryFn: () => apiGet<ModelInfo>(withProfile('/api/model/info', p.name)),
      staleTime: 60_000,
    })),
  });

  // Cron jobs summary for the active profile
  const { data: cronJobs = [] } = useQuery({
    queryKey: ['cron-jobs', activeProfile],
    queryFn: async () => {
      try {
        const res = await apiGet<unknown>(withProfile('/api/cron/jobs', activeProfile));
        return asList<any>(res, 'jobs', 'items');
      } catch {
        return [] as any[];
      }
    },
    staleTime: 45_000,
  });

  const modelStats = useMemo(() => {
    const providers = modelOptions?.providers ?? [];
    const authed = providers.filter((p) => p.authenticated !== false && (p.models?.length ?? 0) > 0);
    const totalModels = authed.reduce((sum, p) => sum + (p.models?.length ?? 0), 0);
    return {
      providerCount: authed.length,
      totalModels,
      topProviders: authed.slice(0, 3).map((p) => p.name || p.slug),
    };
  }, [modelOptions]);

  const weekBars = useMemo(() => {
    const daily = weekUsage?.daily ?? [];
    const last7 = daily.slice(-7).map((row) => {
      const total = Number(
        row.total_tokens ?? (row.input_tokens ?? 0) + (row.output_tokens ?? 0) + (row.cache_read_tokens ?? 0),
      );
      return { day: String(row.day || row.date || '').slice(5), total };
    });
    while (last7.length < 7) {
      last7.unshift({ day: '', total: 0 });
    }
    const total = last7.reduce((s, d) => s + d.total, 0);
    const peak = Math.max(1, ...last7.map((d) => d.total));
    const today = last7[last7.length - 1]?.total ?? 0;
    return { days: last7, total, peak, today };
  }, [weekUsage]);

  const activeCronJobs = useMemo(
    () => cronJobs.filter((j) => j.enabled !== false && j.status !== 'paused' && j.status !== 'disabled'),
    [cronJobs],
  );

  const gatewayHealthy = gateway?.ok !== false && gateway?.gateway_running !== false;
  const needsModelSetup = Boolean(modelOptions) && modelStats.totalModels === 0;
  const showAttention = !gatewayHealthy || needsModelSetup;

  const paletteMeta = PALETTE_META[palette] ?? PALETTE_META.default;

  const jumpTo = (target: SettingsSectionId) => setSection(target);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">工作台总览</h2>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          快速查看智能体团队、模型配置、近 7 天消耗与网关运行状态
        </p>
      </div>

      {/* Attention Callouts (only shown when something needs user action) */}
      {showAttention && (
        <section aria-label="待处理事项" className="space-y-2">
          {!gatewayHealthy && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--warn)]/35 bg-[var(--warn-soft)] px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--warn)] shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">网关连接存在异常或处于降级状态</div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">
                    当前状态：{gateway?.gateway_state || gateway?.overall || '未知'} · 建议前往系统与运维检查 Doctor 诊断
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => jumpTo('system')}
                className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer shrink-0"
              >
                去检查
              </button>
            </div>
          )}

          {needsModelSetup && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--accent)] shrink-0">
                  <Cpu className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">尚未配置可用模型提供方</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    补充 API 密钥或自定义端点后即可驱动所有智能体
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => jumpTo('keys')}
                className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
              >
                去配置密钥
              </button>
            </div>
          )}
        </section>
      )}

      {/* Team Bot Avatar Grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <Bot className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>团队智能体</span>
          </div>
          <button
            type="button"
            onClick={() => jumpTo('profiles')}
            className="inline-flex items-center gap-2 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <span>智能体 · {profiles.length}</span>
            <span>·</span>
            <span>群聊 · {groups.length}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {profilesLoading && profiles.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {profiles.map((p, idx) => {
              const displayName = getProfileDisplayName(p);
              const modelData = botModelQueries[idx]?.data;
              const boundModel = modelData?.model || p.model || '默认模型';
              const isCurrent = p.name === activeProfile;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    setActiveProfile(p.name);
                    setSettingsScope('single');
                    jumpTo('model-main');
                  }}
                  className={cn(
                    'hb-pet-target group flex flex-col items-center rounded-2xl border p-3.5 text-center transition-all cursor-pointer',
                    isCurrent
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35 shadow-2xs'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-panel)]',
                  )}
                >
                  <BotAvatar name={p.name} profile={p} size={42} live />
                  <div className="mt-2 w-full truncate text-xs font-semibold text-[var(--text-primary)]">
                    {displayName}
                  </div>
                  <div className="mt-0.5 w-full truncate text-[10.5px] font-mono-code text-[var(--text-muted)]" title={boundModel}>
                    {boundModel}
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => jumpTo('profiles')}
              className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/50 p-3.5 text-[var(--text-muted)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-all cursor-pointer min-h-[112px]"
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                <Plus className="w-4 h-4" />
              </span>
              <span className="text-xs font-medium">管理 / 新建</span>
            </button>
          </div>
        )}
      </section>

      {/* Overview KPI Tiles Grid (2x3) */}
      <section aria-label="关键指标概览" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {/* 1. Last 7 Days Token Sparkline Tile */}
        <button
          type="button"
          onClick={() => jumpTo('analytics')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--border-strong)] hover:shadow-xs transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <BarChart3 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              近 7 天用量
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="mt-3 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {formatCompactNumber(weekBars.total)}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">tokens</div>
            </div>
            <div className="flex h-10 items-end gap-1 shrink-0" aria-hidden="true">
              {weekBars.days.map((d, i) => {
                const isToday = i === weekBars.days.length - 1;
                const pct = d.total > 0 ? Math.max(14, Math.round((d.total / weekBars.peak) * 100)) : 8;
                return (
                  <span
                    key={i}
                    style={{ height: `${pct}%` }}
                    className={cn(
                      'w-2 rounded-t-[3px] transition-all',
                      isToday
                        ? 'bg-[var(--accent)]'
                        : d.total > 0
                          ? 'bg-[var(--border-strong)]'
                          : 'bg-[var(--bg-surface-2)]',
                    )}
                  />
                );
              })}
            </div>
          </div>

          <div className="mt-3 text-[11px] text-[var(--text-muted)] tabular-nums">
            今日消耗 {formatCompactNumber(weekBars.today)} · @{activeProfile}
          </div>
        </button>

        {/* 2. Models & Providers Tile */}
        <button
          type="button"
          onClick={() => jumpTo('model-main')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--border-strong)] hover:shadow-xs transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Cpu className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              模型与提供方
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="mt-3">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {modelStats.totalModels}
              </span>
              <span className="text-xs text-[var(--text-muted)]">可用模型</span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1">
            {modelStats.topProviders.length > 0 ? (
              modelStats.topProviders.map((name) => (
                <span
                  key={name}
                  className="rounded-md bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)] truncate max-w-[110px]"
                >
                  {name}
                </span>
              ))
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">点击配置模型与提供方</span>
            )}
          </div>
        </button>

        {/* 3. Messaging & Gateway Channels Tile */}
        <button
          type="button"
          onClick={() => jumpTo('channels')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--border-strong)] hover:shadow-xs transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Radio className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              消息与网关
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              {gatewayHealthy ? '在线' : '异常'}
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium',
                gatewayHealthy ? 'bg-[var(--ok-soft)] text-[var(--ok)]' : 'bg-[var(--warn-soft)] text-[var(--warn)]',
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', gatewayHealthy ? 'bg-[var(--ok)]' : 'bg-[var(--warn)]')} />
              {gateway?.version ? `v${gateway.version}` : 'Gateway'}
            </span>
          </div>

          <div className="mt-3 text-[11px] text-[var(--text-muted)] tabular-nums">
            活跃会话 {gateway?.active_sessions ?? 0} · 群聊 {groups.length} 个
          </div>
        </button>

        {/* 4. Scheduled Cron Tasks Tile */}
        <button
          type="button"
          onClick={() => jumpTo('system')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--border-strong)] hover:shadow-xs transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              定时任务
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
              {activeCronJobs.length}
            </span>
            <span className="text-xs text-[var(--text-muted)]">运行中 / 共 {cronJobs.length} 项</span>
          </div>

          <div className="mt-3 truncate text-[11px] text-[var(--text-muted)]">
            {activeCronJobs[0]?.name || activeCronJobs[0]?.schedule || '暂无启用中的定时任务'}
          </div>
        </button>

        {/* 5. Skills & MCP Capabilities Tile */}
        <button
          type="button"
          onClick={() => jumpTo('skills')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--border-strong)] hover:shadow-xs transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Sparkles className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              能力与扩展
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="mt-3 text-base font-semibold text-[var(--text-primary)]">
            Skills · MCP · 插件
          </div>

          <div className="mt-3 flex flex-wrap gap-1">
            {['技能库', 'MCP 服务', '工具集'].map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]"
              >
                {tag}
              </span>
            ))}
          </div>
        </button>

        {/* 6. Theme & Appearance Tile */}
        <button
          type="button"
          onClick={() => jumpTo('general')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--border-strong)] hover:shadow-xs transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <SunMoon className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              外观与风格
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-base font-semibold text-[var(--text-primary)] truncate">
              {paletteMeta.label}
            </span>
            <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
              <span
                className="inline-flex h-5 w-7 items-center justify-end rounded-md border border-[var(--border-subtle)] pr-1"
                style={{ background: paletteMeta.lightBg }}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: paletteMeta.lightAccent }} />
              </span>
              <span
                className="inline-flex h-5 w-7 items-center justify-end rounded-md border border-[var(--border-subtle)] pr-1"
                style={{ background: paletteMeta.darkBg }}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: paletteMeta.darkAccent }} />
              </span>
            </span>
          </div>

          <div className="mt-3 text-[11px] text-[var(--text-muted)]">
            {chatLayout === 'editorial' ? '平铺文档' : '柔和气泡'} · {MOTION_LABEL[motionLevel]}
          </div>
        </button>
      </section>
    </div>
  );
}
