import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plug, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { apiDel, apiGet, apiPost, withProfile } from '@/lib/api';
import { asList } from '@/lib/format';
import { useUiStore } from '@/stores/uiStore';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

export function McpSettingsPanel() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const [tab, setTab] = useState<'installed' | 'catalog'>('installed');
  const [query, setQuery] = useState('');

  const { data: servers = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ['mcp-servers', activeProfile],
    queryFn: async () => asList<any>(await apiGet(withProfile('/api/mcp/servers', activeProfile)), 'servers', 'items'),
  });

  const { data: catalog = [], isLoading: catLoading } = useQuery({
    queryKey: ['mcp-catalog', activeProfile],
    queryFn: async () => asList<any>(await apiGet(withProfile('/api/mcp/catalog', activeProfile)), 'catalog', 'servers', 'items'),
    enabled: tab === 'catalog',
    staleTime: 120_000,
  });

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter((c: any) =>
      String(c.name || c.id || '').toLowerCase().includes(q) || String(c.description || '').toLowerCase().includes(q),
    );
  }, [catalog, query]);

  const installFromCatalog = async (entry: any) => {
    const id = entry.id || entry.slug || entry.name;
    try {
      await apiPost(withProfile('/api/mcp/catalog/install', activeProfile), { id, name: entry.name });
      await refetch();
      setTab('installed');
      toast.success(`已安装 MCP 服务：${entry.name || id}`);
    } catch (err) {
      toast.error(`安装失败：${(err as Error).message}`);
    }
  };

  const deleteServer = async (name: string) => {
    if (!window.confirm(`确认移除 MCP 服务「${name}」？`)) return;
    try {
      await apiDel(withProfile(`/api/mcp/servers/${encodeURIComponent(name)}`, activeProfile));
      await refetch();
      toast.success(`已移除 ${name}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">MCP 服务管理</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">管理已配置的 Model Context Protocol 服务器或从目录一键安装</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-xl bg-[var(--bg-surface-2)] p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('installed')}
              className={`rounded-lg px-3 py-1 font-medium cursor-pointer ${tab === 'installed' ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
            >
              已配置 ({servers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('catalog')}
              className={`rounded-lg px-3 py-1 font-medium cursor-pointer ${tab === 'catalog' ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
            >
              服务目录
            </button>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void refetch()}>
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {tab === 'installed' ? (
        isLoading ? (
          <Skeleton className="h-36 w-full" />
        ) : servers.length === 0 ? (
          <GlassCard>
            <EmptyState
              icon={<Plug className="w-5 h-5" />}
              title="还没有配置 MCP 服务"
              description="切换到「服务目录」从 60+ 官方精选 MCP 服务中一键安装。"
              action={<Button variant="primary" size="sm" onClick={() => setTab('catalog')}>浏览服务目录</Button>}
            />
          </GlassCard>
        ) : (
          <div className="space-y-2.5">
            {servers.map((s: any) => (
              <GlassCard key={s.name} padding="sm" className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{s.name}</span>
                    <Badge tone={s.enabled !== false ? 'ok' : 'neutral'}>{s.status || (s.enabled !== false ? '已启用' : '已停用')}</Badge>
                  </div>
                  <div className="mt-0.5 text-xs font-mono-code text-[var(--text-muted)] truncate">
                    {s.url || [s.command, ...(s.args ?? [])].join(' ')}
                  </div>
                </div>
                <Button variant="ghost" size="icon" onClick={() => void deleteServer(s.name)} className="hover:text-[var(--err)]">
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </GlassCard>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索 MCP 目录…"
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs focus:outline-none"
            />
          </div>
          {catLoading ? (
            <Skeleton className="h-56 w-full" />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {filteredCatalog.map((c: any, idx: number) => (
                <GlassCard key={c.id || c.name || idx} padding="sm" className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{c.name || c.id}</div>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">{c.description || '—'}</p>
                  </div>
                  <Button variant="secondary" size="xs" onClick={() => void installFromCatalog(c)} className="shrink-0">
                    <Plus className="w-3 h-3" /> 安装
                  </Button>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
