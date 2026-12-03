import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Brain, Pause, Play, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { apiGet, apiPost, withProfile } from '@/lib/api';
import { asList, formatSafeValue } from '@/lib/format';
import { useUiStore } from '@/stores/uiStore';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

export function MemoryPanel() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const { data: memData, isLoading: memLoading, refetch: refetchMem } = useQuery({
    queryKey: ['memory', activeProfile],
    queryFn: () => apiGet<any>(withProfile('/api/memory', activeProfile)),
  });

  const { data: graphData, isLoading: graphLoading, refetch: refetchGraph } = useQuery({
    queryKey: ['learning-graph', activeProfile],
    queryFn: () => apiGet<any>(withProfile('/api/learning/graph', activeProfile)),
  });

  const { data: curatorData, refetch: refetchCurator } = useQuery({
    queryKey: ['curator', activeProfile],
    queryFn: () => apiGet<any>(withProfile('/api/curator', activeProfile)),
  });

  const { data: nodeDetail } = useQuery({
    queryKey: ['learning-node', selectedNodeId, activeProfile],
    queryFn: () => apiGet<any>(withProfile(`/api/learning/node?id=${encodeURIComponent(selectedNodeId!)}`, activeProfile)),
    enabled: Boolean(selectedNodeId),
  });

  const activeProvider = memData?.active || memData?.active_provider || '内置默认记忆';
  const providers = asList<any>(memData?.providers, 'providers');
  const nodes = asList<any>(graphData?.nodes, 'nodes');
  const edges = asList<any>(graphData?.edges, 'edges');

  // Safely render graph stats (fixes the old `[object Object]` bug completely!)
  const statEntries =
    graphData?.stats && typeof graphData.stats === 'object'
      ? Object.entries(graphData.stats as Record<string, unknown>)
      : [];

  const handleToggleCurator = async () => {
    try {
      await apiPost(withProfile('/api/curator/paused', activeProfile), { paused: !curatorData?.paused });
      await refetchCurator();
      toast.success(curatorData?.paused ? '已恢复技能策展器' : '已暂停技能策展器');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleRunCurator = async () => {
    try {
      await apiPost(withProfile('/api/curator/run', activeProfile), {});
      toast.success('已触发 Curator 后台学习整理');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleResetMemory = async () => {
    if (!window.confirm('确认重置当前档案的记忆数据？此操作不可撤销。')) return;
    try {
      await apiPost(withProfile('/api/memory/reset', activeProfile), {});
      await refetchMem();
      toast.success('已重置记忆');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold tracking-tight">记忆与学习图谱</h1>
            <p className="text-xs text-[var(--text-secondary)]">档案 @{activeProfile} · 持久记忆提供方、技能策展与知识图谱</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => { void refetchMem(); void refetchGraph(); void refetchCurator(); }}>
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
        </div>

        {/* Memory & Curator Row */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <GlassCard className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-[var(--text-muted)]" />
                <h2 className="text-sm font-semibold">持久记忆提供方</h2>
              </div>
              <Badge tone={memData?.active ? 'ok' : 'neutral'}>{activeProvider}</Badge>
            </div>
            {memLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : (
              <div className="space-y-2 text-xs">
                {providers.length > 0 ? (
                  providers.map((p: any, i: number) => (
                    <div key={p.id || p.name || i} className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2">
                      <div>
                        <div className="font-medium text-[var(--text-primary)]">{p.label || p.name || p.id}</div>
                        {p.description && <div className="text-[11px] text-[var(--text-muted)]">{p.description}</div>}
                      </div>
                      <Badge tone={p.active || p.configured ? 'ok' : 'neutral'}>
                        {p.active ? '当前启用' : p.configured ? '已配置' : '未启用'}
                      </Badge>
                    </div>
                  ))
                ) : (
                  <p className="text-[var(--text-muted)]">当前使用 Hermes 内置本地记忆存储。</p>
                )}
                <div className="pt-2">
                  <Button variant="danger" size="xs" onClick={() => void handleResetMemory()}>
                    <RotateCcw className="w-3 h-3" /> 重置记忆
                  </Button>
                </div>
              </div>
            )}
          </GlassCard>

          <GlassCard className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--text-muted)]" />
                <h2 className="text-sm font-semibold">技能策展器 (Curator)</h2>
              </div>
              <Badge tone={curatorData?.paused ? 'warn' : 'ok'}>
                {curatorData?.paused ? '已暂停' : '运行中'}
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Curator 会在后台自动提炼对话中学到的可复用技能，并保持 Learned Skills 更新。
            </p>
            <div className="flex items-center gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => void handleToggleCurator()}>
                {curatorData?.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                {curatorData?.paused ? '恢复运行' : '暂停'}
              </Button>
              <Button variant="primary" size="sm" onClick={() => void handleRunCurator()}>
                立即整理一次
              </Button>
            </div>
          </GlassCard>
        </div>

        {/* Learning Graph (Zero [object Object]!) */}
        <GlassCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">学习图谱 (Learning Graph)</h2>
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">节点 {nodes.length}</Badge>
              <Badge tone="neutral">关联 {edges.length}</Badge>
              {statEntries.map(([k, v]) => (
                <Badge key={k} tone="accent">
                  {k}: {formatSafeValue(v)}
                </Badge>
              ))}
            </div>
          </div>

          {graphLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : nodes.length === 0 ? (
            <EmptyState icon={<Brain className="w-5 h-5" />} title="学习图谱暂无节点" description="随着对话与记忆积累，这里会展示自动构建的实体与关系。" />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-7 flex flex-wrap gap-2 max-h-80 overflow-y-auto content-start">
                {nodes.map((n: any, i: number) => {
                  const id = String(n.id ?? n.key ?? i);
                  const active = selectedNodeId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelectedNodeId(id)}
                      className={`rounded-xl border px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-active)] border-[var(--border-strong)] font-semibold'
                          : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span>{n.label || n.title || n.name || id}</span>
                      {n.kind && <span className="ml-1.5 text-[10px] text-[var(--text-muted)]">{n.kind}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 text-xs">
                {!selectedNodeId ? (
                  <div className="py-8 text-center text-[var(--text-muted)]">点击左侧任意知识节点查看详细信息</div>
                ) : !nodeDetail ? (
                  <Skeleton className="h-24 w-full" />
                ) : (
                  <div className="space-y-2">
                    <div className="font-semibold text-sm">{nodeDetail.label || nodeDetail.title || selectedNodeId}</div>
                    {Object.entries(nodeDetail as Record<string, unknown>).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2 py-1 border-b border-[var(--border-subtle)] last:border-0">
                        <span className="text-[var(--text-muted)] font-mono-code shrink-0">{k}</span>
                        <span className="text-right text-[var(--text-primary)] break-all">{formatSafeValue(v)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
