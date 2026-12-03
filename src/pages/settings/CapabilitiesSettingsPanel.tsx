import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, Lock, Package, Puzzle, RefreshCw, Search, ShieldCheck, Unlock, Wrench } from 'lucide-react';
import { apiGet, apiPost, withProfile } from '@/lib/api';
import { asList } from '@/lib/format';
import { formatFanoutSummary, lockSkillOnTargets, toggleSkillOnTargets, useSettingsTarget } from '@/lib/settingsScope';
import { useDashboardPlugins } from '@/hooks/useGatewayQueries';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/EmptyState';
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer';
import { toast } from 'sonner';

export function CapabilitiesSettingsPanel({ initialTab = 'skills' }: { initialTab?: 'skills' | 'hub' | 'plugins' | 'toolsets' | 'achievements' }) {
  const { activeProfile, isGlobal, targetProfiles, targetLabel } = useSettingsTarget();
  const [tab, setTab] = useState<'skills' | 'hub' | 'plugins' | 'toolsets' | 'achievements'>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [search, setSearch] = useState('');
  const [hubQuery, setHubQuery] = useState('');
  const [viewingSkill, setViewingSkill] = useState<{ name: string; content?: string; loading?: boolean } | null>(null);

  const { data: skills = [], isLoading: skillsLoading, refetch: refetchSkills } = useQuery({
    queryKey: ['skills', activeProfile],
    queryFn: async () => asList<any>(await apiGet(withProfile('/api/skills', activeProfile)), 'skills'),
  });

  const { data: hubResults = [], isFetching: hubSearching, refetch: runHubSearch } = useQuery({
    queryKey: ['skills-hub', hubQuery, activeProfile],
    queryFn: async () => {
      const path = hubQuery.trim()
        ? `/api/skills/hub/search?q=${encodeURIComponent(hubQuery.trim())}&limit=30`
        : '/api/skills/hub/official';
      return asList<any>(await apiGet(withProfile(path, activeProfile)), 'results', 'skills', 'items');
    },
    enabled: tab === 'hub',
  });

  const { data: plugins = [], refetch: refetchPlugins } = useDashboardPlugins();

  const { data: toolsets = [], isLoading: tsLoading, refetch: refetchToolsets } = useQuery({
    queryKey: ['toolsets', activeProfile],
    queryFn: async () => asList<any>(await apiGet(withProfile('/api/tools/toolsets', activeProfile)), 'toolsets'),
    enabled: tab === 'toolsets',
  });

  const { data: achievementsData } = useQuery({
    queryKey: ['achievements'],
    queryFn: () => apiGet<any>('/api/plugins/hermes-achievements/achievements'),
    enabled: tab === 'achievements',
  });

  const filteredSkills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter((s: any) =>
      String(s.name || '').toLowerCase().includes(q) || String(s.description || '').toLowerCase().includes(q) || String(s.category || '').toLowerCase().includes(q),
    );
  }, [skills, search]);

  const toggleSkill = async (s: any) => {
    try {
      const res = await toggleSkillOnTargets(targetProfiles, s.name, !s.enabled);
      await refetchSkills();
      const summary = formatFanoutSummary(`${s.name} 已${s.enabled ? '停用' : '启用'}`, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const toggleSkillLock = async (s: any) => {
    try {
      const res = await lockSkillOnTargets(targetProfiles, s.name, !s.locked);
      await refetchSkills();
      const summary = formatFanoutSummary(`${s.name} 已${s.locked ? '解锁' : '锁定'}`, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const openSkillDoc = async (name: string) => {
    setViewingSkill({ name, loading: true });
    try {
      const res = await apiGet<any>(withProfile(`/api/skills/content?name=${encodeURIComponent(name)}`, activeProfile));
      setViewingSkill({ name, content: res?.content ?? res?.text ?? JSON.stringify(res, null, 2) });
    } catch (err) {
      setViewingSkill({ name, content: `读取失败：${(err as Error).message}` });
    }
  };

  const installHubSkill = async (identifier: string) => {
    try {
      toast.info(`正在安全扫描并安装 ${identifier}…`);
      await apiPost(withProfile('/api/skills/hub/install', activeProfile), { identifier });
      await refetchSkills();
      toast.success(`已安装技能 ${identifier}`);
    } catch (err) {
      toast.error(`安装失败：${(err as Error).message}`);
    }
  };

  const achievements = asList<any>(achievementsData, 'achievements', 'items');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">技能、插件与工具集</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            当前作用范围：{targetLabel}
            {isGlobal ? '（启停/锁定技能将一键同步到全部智能体）' : ' · 管理已装技能、Skills Hub 市场、插件和工具集'}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface-2)] p-1 text-xs overflow-x-auto">
          {(
            [
              { id: 'skills', label: `技能 (${skills.length})`, icon: Package },
              { id: 'hub', label: 'Skills Hub', icon: ShieldCheck },
              { id: 'plugins', label: `插件 (${plugins.length})`, icon: Puzzle },
              { id: 'toolsets', label: '工具集', icon: Wrench },
              { id: 'achievements', label: '成就', icon: Award },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2.5 py-1 font-medium whitespace-nowrap cursor-pointer ${
                tab === t.id ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'skills' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索已安装技能名称、分类或描述…"
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>
            <Button variant="ghost" size="icon" onClick={() => void refetchSkills()}>
              <RefreshCw className="w-3.5 h-3.5" />
            </Button>
          </div>

          {skillsLoading ? (
            <Skeleton className="h-52 w-full" />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {filteredSkills.map((s: any) => (
                <GlassCard key={s.name} padding="sm" className="flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void openSkillDoc(s.name)}
                        className="text-sm font-semibold hover:underline text-left truncate cursor-pointer"
                      >
                        {s.name}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleSkillLock(s)}
                          title={s.locked ? '已锁定（点击解锁）' : '未锁定（点击锁定防止智能体修改）'}
                          className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          {s.locked ? <Lock className="w-3.5 h-3.5 text-[var(--warn)]" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                        <Button variant={s.enabled ? 'primary' : 'secondary'} size="xs" onClick={() => void toggleSkill(s)}>
                          {s.enabled ? '已启用' : '已停用'}
                        </Button>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">{s.description}</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                    {s.category && <Badge tone="neutral">{s.category}</Badge>}
                    {s.provenance && <Badge tone="neutral">{s.provenance}</Badge>}
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'hub' && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              value={hubQuery}
              onChange={(e) => setHubQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void runHubSearch(); }}
              placeholder="输入关键词搜索 Skills Hub 或留空浏览官方推荐…"
              className="flex-1 h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-xs focus:outline-none"
            />
            <Button variant="primary" size="sm" loading={hubSearching} onClick={() => void runHubSearch()}>
              搜索
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {hubResults.map((item: any, idx: number) => {
              const id = item.identifier || item.name || item.slug || String(idx);
              return (
                <GlassCard key={id} padding="sm" className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{item.name || id}</div>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">{item.description || '—'}</p>
                  </div>
                  <Button variant="secondary" size="xs" onClick={() => void installHubSkill(id)}>
                    安装
                  </Button>
                </GlassCard>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'plugins' && (
        <div className="space-y-2.5">
          {plugins.map((p) => (
            <GlassCard key={p.name} padding="sm" className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{p.label || p.name}</span>
                  {p.version && <Badge tone="neutral">v{p.version}</Badge>}
                  {p.source && <Badge tone="neutral">{p.source}</Badge>}
                </div>
                {p.description && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{p.description}</p>}
              </div>
              <Badge tone="ok" dot>已加载</Badge>
            </GlassCard>
          ))}
          <Button variant="secondary" size="xs" onClick={() => void refetchPlugins()}>
            <RefreshCw className="w-3 h-3" /> 重新扫描插件
          </Button>
        </div>
      )}

      {tab === 'toolsets' && (
        <div className="space-y-2.5">
          {tsLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {toolsets.map((ts: any) => (
                <GlassCard key={ts.name} padding="sm" className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{ts.label || ts.name}</span>
                    <Badge tone={ts.enabled ? 'ok' : 'neutral'}>{ts.enabled ? '已启用' : '未启用'}</Badge>
                  </div>
                  {ts.description && <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{ts.description}</p>}
                  {Array.isArray(ts.tools) && (
                    <div className="text-[11px] text-[var(--text-muted)]">包含 {ts.tools.length} 个工具</div>
                  )}
                </GlassCard>
              ))}
            </div>
          )}
          <Button variant="ghost" size="xs" onClick={() => void refetchToolsets()}>刷新工具集</Button>
        </div>
      )}

      {tab === 'achievements' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {achievements.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-8">暂无成就数据</div>
          ) : (
            achievements.map((a: any, i: number) => (
              <GlassCard key={a.id || a.key || i} padding="sm" className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold">{a.title || a.name}</div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">{a.description}</p>
                </div>
                <Badge tone={a.unlocked || a.earned ? 'ok' : 'neutral'}>
                  {a.unlocked || a.earned ? '已解锁' : '未解锁'}
                </Badge>
              </GlassCard>
            ))
          )}
        </div>
      )}

      <Modal open={Boolean(viewingSkill)} onClose={() => setViewingSkill(null)} title={viewingSkill?.name || '技能文档'} size="lg">
        {viewingSkill?.loading ? <Skeleton className="h-52 w-full" /> : <MarkdownRenderer content={viewingSkill?.content ?? ''} />}
      </Modal>
    </div>
  );
}
