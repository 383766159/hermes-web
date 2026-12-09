import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiDel, apiGet, apiPost, apiPut, withProfile } from '@/lib/api';
import { asList } from '@/lib/format';
import { useMcpRuntimeStatus } from '@/hooks/useGatewayQueries';
import { useUiStore } from '@/stores/uiStore';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

interface McpToolItem {
  name: string;
  description?: string;
}

export function McpSettingsPanel() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const [expandedServer, setExpandedServer] = useState<string | null>(null);
  const [discoveredTools, setDiscoveredTools] = useState<Record<string, McpToolItem[]>>({});
  const [testingName, setTestingName] = useState<string | null>(null);
  const [busyToggle, setBusyToggle] = useState<string | null>(null);
  const [busyToolKey, setBusyToolKey] = useState<string | null>(null);

  // Add Server Modal state
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'http' | 'stdio'>('http');
  const [addName, setAddName] = useState('');
  const [addUrl, setAddUrl] = useState('');
  const [addToken, setAddToken] = useState('');
  const [addCmd, setAddCmd] = useState('');
  const [addArgs, setAddArgs] = useState('');
  const [savingAdd, setSavingAdd] = useState(false);

  const { data: servers = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ['mcp-servers', activeProfile],
    queryFn: async () => asList<any>(await apiGet(withProfile('/api/mcp/servers', activeProfile)), 'servers', 'items'),
  });

  const { data: runtimeRows = [], refetch: refetchRuntime } = useMcpRuntimeStatus(activeProfile);
  const runtimeByName = useMemo(() => {
    const map = new Map<string, any>();
    for (const r of runtimeRows) {
      if (r?.name) map.set(r.name, r);
    }
    return map;
  }, [runtimeRows]);

  const handleToggleEnabled = async (srv: any) => {
    const nextEnabled = srv.enabled === false;
    setBusyToggle(srv.name);
    try {
      await apiPut(withProfile(`/api/mcp/servers/${encodeURIComponent(srv.name)}/enabled`, activeProfile), {
        enabled: nextEnabled,
      });
      await Promise.all([refetch(), refetchRuntime()]);
      toast.success(`${srv.name} 已${nextEnabled ? '启用' : '停用'}`);
    } catch (err) {
      toast.error(`切换失败：${(err as Error).message}`);
    } finally {
      setBusyToggle(null);
    }
  };

  const handleTestServer = async (srv: any) => {
    setTestingName(srv.name);
    setExpandedServer(srv.name);
    try {
      const res = await apiPost<any>(
        withProfile(`/api/mcp/servers/${encodeURIComponent(srv.name)}/test`, activeProfile),
        {},
      );
      const rawTools = Array.isArray(res?.tools)
        ? res.tools
        : Array.isArray(res?.discovered_tools)
          ? res.discovered_tools
          : [];
      const parsed: McpToolItem[] = rawTools
        .map((t: any) =>
          typeof t === 'string'
            ? { name: t }
            : t && typeof t.name === 'string'
              ? { name: t.name, description: typeof t.description === 'string' ? t.description : undefined }
              : null,
        )
        .filter((x: McpToolItem | null): x is McpToolItem => x !== null);
      if (parsed.length > 0) {
        setDiscoveredTools((prev) => ({ ...prev, [srv.name]: parsed }));
      }
      await refetchRuntime();
      if (res?.ok === false || res?.error) {
        toast.error(`${srv.name} 连接失败：${res?.error || '未知错误'}`);
      } else {
        toast.success(`${srv.name} 连接正常${parsed.length > 0 ? ` · 发现 ${parsed.length} 个工具` : ''}`);
      }
    } catch (err) {
      toast.error(`测试失败：${(err as Error).message}`);
    } finally {
      setTestingName(null);
    }
  };

  const handleToggleTool = async (srv: any, toolName: string) => {
    const currentToolsCfg = (srv.tools && typeof srv.tools === 'object' ? srv.tools : {}) as {
      include?: string[] | null;
      exclude?: string[] | null;
    };
    const excludeSet = new Set<string>(Array.isArray(currentToolsCfg.exclude) ? currentToolsCfg.exclude : []);
    const includeArr = Array.isArray(currentToolsCfg.include) && currentToolsCfg.include.length > 0 ? [...currentToolsCfg.include] : null;

    let nextInclude: string[] | null = includeArr;
    let nextExclude: string[] | null = null;

    if (includeArr) {
      if (includeArr.includes(toolName)) {
        nextInclude = includeArr.filter((n) => n !== toolName);
      } else {
        nextInclude = [...includeArr, toolName];
      }
    } else {
      if (excludeSet.has(toolName)) {
        excludeSet.delete(toolName);
      } else {
        excludeSet.add(toolName);
      }
      nextExclude = Array.from(excludeSet);
    }

    const key = `${srv.name}:${toolName}`;
    setBusyToolKey(key);
    try {
      await apiPut(withProfile(`/api/mcp/servers/${encodeURIComponent(srv.name)}/tools`, activeProfile), {
        include: nextInclude,
        exclude: nextExclude,
      });
      await Promise.all([refetch(), refetchRuntime()]);
    } catch (err) {
      toast.error(`工具状态更新失败：${(err as Error).message}`);
    } finally {
      setBusyToolKey(null);
    }
  };

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = addName.trim();
    if (!name) {
      toast.error('请填写服务名称');
      return;
    }
    const body: Record<string, unknown> = { name };
    if (addMode === 'http') {
      if (!addUrl.trim()) {
        toast.error('请填写 MCP 服务 URL');
        return;
      }
      body.url = addUrl.trim();
      if (addToken.trim()) body.bearer_token = addToken.trim();
    } else {
      if (!addCmd.trim()) {
        toast.error('请填写启动命令');
        return;
      }
      body.command = addCmd.trim();
      body.args = addArgs
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    }
    setSavingAdd(true);
    try {
      await apiPost(withProfile('/api/mcp/servers', activeProfile), body);
      await Promise.all([refetch(), refetchRuntime()]);
      setAddOpen(false);
      setAddName('');
      setAddUrl('');
      setAddToken('');
      setAddCmd('');
      setAddArgs('');
      toast.success(`已添加 MCP 服务：${name}`);
    } catch (err) {
      toast.error(`添加失败：${(err as Error).message}`);
    } finally {
      setSavingAdd(false);
    }
  };

  const deleteServer = async (name: string) => {
    if (!window.confirm(`确认移除 MCP 服务「${name}」？`)) return;
    try {
      await apiDel(withProfile(`/api/mcp/servers/${encodeURIComponent(name)}`, activeProfile));
      await Promise.all([refetch(), refetchRuntime()]);
      toast.success(`已移除 ${name}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">MCP 服务与工具控制中心</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Hermes 1.0.0 统一管理配置与插件内置 MCP 服务，支持服务启停与单工具实时热开关
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> 添加服务
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              void refetch();
              void refetchRuntime();
            }}
            title="刷新状态"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', isFetching && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-36 w-full" />
      ) : servers.length === 0 ? (
        <GlassCard>
          <EmptyState
            icon={<Plug className="w-5 h-5" />}
            title="还没有配置 MCP 服务"
            description="点击右上角「添加服务」接入 HTTP / SSE 或本地 Stdio MCP 服务器，也可以在「能力与插件」中安装自带 MCP 的官方插件。"
            action={
              <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> 添加 MCP 服务
              </Button>
            }
          />
        </GlassCard>
      ) : (
        <div className="space-y-2.5">
          {servers.map((s: any) => {
            const rt = runtimeByName.get(s.name);
            const enabled = s.enabled !== false;
            const isPlugin = s.source === 'plugin';
            const expanded = expandedServer === s.name;
            const rtTools: McpToolItem[] = Array.isArray(rt?.tools)
              ? rt.tools.map((t: any) => (typeof t === 'string' ? { name: t } : { name: t?.name || String(t) }))
              : [];
            const toolList = discoveredTools[s.name] ?? rtTools;
            const excludeSet = new Set<string>(Array.isArray(s.tools?.exclude) ? s.tools.exclude : []);
            const includeSet =
              Array.isArray(s.tools?.include) && s.tools.include.length > 0 ? new Set<string>(s.tools.include) : null;
            const rtStatus = String(rt?.status || (enabled ? 'configured' : 'disabled')).toLowerCase();

            return (
              <GlassCard key={s.name} padding="sm" className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{s.name}</span>
                      <Badge
                        tone={
                          !enabled || rtStatus === 'disabled'
                            ? 'neutral'
                            : rtStatus === 'failed'
                              ? 'err'
                              : rtStatus === 'connected'
                                ? 'ok'
                                : 'accent'
                        }
                      >
                        {!enabled
                          ? '已停用'
                          : rtStatus === 'connected'
                            ? `已连接${rt?.tool_count ? ` · ${rt.tool_count} 工具` : ''}`
                            : rtStatus === 'failed'
                              ? '连接失败'
                              : rtStatus === 'lazy'
                                ? '按需唤醒'
                                : '已启用'}
                      </Badge>
                      {isPlugin && (
                        <Badge tone="neutral">插件 · {s.plugin || 'builtin'}</Badge>
                      )}
                      {s.transport && (
                        <span className="rounded bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-code text-[var(--text-muted)] uppercase">
                          {s.transport}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs font-mono-code text-[var(--text-muted)] truncate">
                      {s.description || s.url || [s.command, ...(s.args ?? [])].join(' ') || '—'}
                    </div>
                    {rt?.error && (
                      <div className="mt-1 text-[11px] text-[var(--err)] line-clamp-2">{rt.error}</div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="secondary"
                      size="xs"
                      loading={testingName === s.name}
                      onClick={() => void handleTestServer(s)}
                      title="测试连接并拉取工具列表"
                    >
                      <FlaskConical className="w-3 h-3" />
                      工具
                    </Button>

                    {/* Live Enable/Disable Switch (config & plugin servers) */}
                    <button
                      type="button"
                      disabled={busyToggle === s.name}
                      onClick={() => void handleToggleEnabled(s)}
                      title={enabled ? '停用此 MCP 服务' : '启用此 MCP 服务'}
                      aria-label={`切换 ${s.name} 启用状态`}
                      className={cn(
                        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50',
                        enabled ? 'bg-[var(--ok)]' : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]',
                      )}
                    >
                      <span
                        className={cn(
                          'inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform',
                          enabled ? 'translate-x-[18px]' : 'translate-x-[3px]',
                        )}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedServer(expanded ? null : s.name)}
                      title={expanded ? '收起工具列表' : '展开工具管理'}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', expanded && 'rotate-180')} />
                    </button>

                    {!isPlugin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => void deleteServer(s.name)}
                        className="hover:text-[var(--err)]"
                        title="移除服务"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Per-Tool Live Hot Toggle Panel */}
                {expanded && (
                  <div className="border-t border-[var(--border-subtle)] pt-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                        <Wrench className="w-3 h-3" />
                        单工具实时热开关（无需重连）
                      </span>
                      {excludeSet.size > 0 && <span>已禁用 {excludeSet.size} 项</span>}
                    </div>

                    {toolList.length === 0 ? (
                      <div className="flex items-center justify-between rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-muted)]">
                        <span>尚未拉取该服务的工具清单，点击「测试并拉取」以单独开关工具。</span>
                        <Button
                          variant="secondary"
                          size="xs"
                          loading={testingName === s.name}
                          onClick={() => void handleTestServer(s)}
                        >
                          拉取工具
                        </Button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {toolList.map((tool) => {
                          const isAllowed = includeSet ? includeSet.has(tool.name) : !excludeSet.has(tool.name);
                          const isBusy = busyToolKey === `${s.name}:${tool.name}`;
                          return (
                            <button
                              key={tool.name}
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleTool(s, tool.name)}
                              title={tool.description || tool.name}
                              className={cn(
                                'flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer disabled:opacity-60',
                                isAllowed
                                  ? 'border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
                                  : 'border-[var(--border-subtle)]/60 bg-[var(--bg-panel)]/40 opacity-60 hover:opacity-85',
                              )}
                            >
                              <div className="min-w-0">
                                <div className="truncate font-mono-code text-[11.5px] font-medium text-[var(--text-primary)]">
                                  {tool.name}
                                </div>
                                {tool.description && (
                                  <div className="truncate text-[10.5px] text-[var(--text-muted)] mt-0.5">
                                    {tool.description}
                                  </div>
                                )}
                              </div>
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
                              ) : isAllowed ? (
                                <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0" />
                              ) : (
                                <XCircle className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Add Custom MCP Server Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="添加 MCP 服务"
        subtitle="支持远程 HTTP/SSE 服务或本地 Stdio 命令进程"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setAddOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" loading={savingAdd} onClick={(e) => void handleAddServer(e)}>
              保存并添加
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleAddServer(e)} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-surface-2)] p-1">
            {(['http', 'stdio'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setAddMode(m)}
                className={cn(
                  'rounded-lg py-1.5 font-medium transition-colors cursor-pointer',
                  addMode === m
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                    : 'text-[var(--text-muted)]',
                )}
              >
                {m === 'http' ? '远程 HTTP / SSE' : '本地 Stdio 命令'}
              </button>
            ))}
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">服务名称</label>
            <input
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              placeholder="例如 github / notion / postgres"
              className="w-full h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 text-xs font-mono-code focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          {addMode === 'http' ? (
            <>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">Endpoint URL</label>
                <input
                  value={addUrl}
                  onChange={(e) => setAddUrl(e.target.value)}
                  placeholder="https://mcp.example.com/sse"
                  className="w-full h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 text-xs font-mono-code focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">Bearer Token（可选）</label>
                <input
                  type="password"
                  value={addToken}
                  onChange={(e) => setAddToken(e.target.value)}
                  placeholder="留空表示无需鉴权或使用 OAuth"
                  className="w-full h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 text-xs font-mono-code focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">启动命令</label>
                <input
                  value={addCmd}
                  onChange={(e) => setAddCmd(e.target.value)}
                  placeholder="例如 npx 或 uvx"
                  className="w-full h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 text-xs font-mono-code focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">参数（空格分隔）</label>
                <input
                  value={addArgs}
                  onChange={(e) => setAddArgs(e.target.value)}
                  placeholder="-y @modelcontextprotocol/server-filesystem /path"
                  className="w-full h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 text-xs font-mono-code focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
            </>
          )}
        </form>
      </Modal>
    </div>
  );
}
