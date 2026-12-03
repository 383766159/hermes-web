import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Radio, RefreshCw, Search, ShieldCheck, Webhook, X } from 'lucide-react';
import { apiGet, apiPost, apiPut, withProfile } from '@/lib/api';
import { asList, formatRelativeTime } from '@/lib/format';
import { useUiStore } from '@/stores/uiStore';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

/** Semantic status badge mapping — disabled/not_configured is NEVER green! */
function getPlatformBadge(p: any): { label: string; tone: BadgeTone } {
  const st = String(p.state || p.status || '').toLowerCase();
  if (st === 'connected' || st === 'online' || (p.enabled && p.gateway_running && p.configured)) {
    return { label: '已连接', tone: 'ok' };
  }
  if (st === 'configured' || (p.configured && p.enabled)) {
    return { label: '已配置', tone: 'warn' };
  }
  if (st === 'error' || st === 'failed') {
    return { label: '异常', tone: 'err' };
  }
  if (st === 'disabled' || p.enabled === false) {
    return { label: '未启用', tone: 'neutral' };
  }
  return { label: '未配置', tone: 'neutral' };
}

export function ChannelsSettingsPanel({ initialTab = 'platforms' }: { initialTab?: 'platforms' | 'pairing' | 'webhooks' }) {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const [tab, setTab] = useState<'platforms' | 'pairing' | 'webhooks'>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'connected' | 'disabled'>('all');
  const [editingPlatform, setEditingPlatform] = useState<any | null>(null);
  const [envDraft, setEnvDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Pairing 8-char code form
  const [codePlatform, setCodePlatform] = useState('telegram');
  const [codeValue, setCodeValue] = useState('');

  const { data: platformsRes, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['messaging-platforms', activeProfile],
    queryFn: () => apiGet<any>(withProfile('/api/messaging/platforms', activeProfile)),
  });

  const { data: pairingRes, refetch: refetchPairing } = useQuery({
    queryKey: ['pairing'],
    queryFn: () => apiGet<{ pending?: any[]; approved?: any[] }>('/api/pairing'),
    enabled: tab === 'pairing',
  });

  const { data: webhooksRes, refetch: refetchWebhooks } = useQuery({
    queryKey: ['webhooks', activeProfile],
    queryFn: () => apiGet<any>(withProfile('/api/webhooks', activeProfile)),
    enabled: tab === 'webhooks',
  });

  const platforms = useMemo(() => asList<any>(platformsRes, 'platforms', 'items'), [platformsRes]);

  const filteredPlatforms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return platforms.filter((p) => {
      const badge = getPlatformBadge(p);
      if (statusFilter === 'connected' && badge.tone !== 'ok') return false;
      if (statusFilter === 'disabled' && badge.tone === 'ok') return false;
      if (!q) return true;
      return String(p.name || p.id || '').toLowerCase().includes(q);
    });
  }, [platforms, search, statusFilter]);

  const handleSavePlatform = async () => {
    if (!editingPlatform) return;
    setSaving(true);
    try {
      const updates: Record<string, string> = {};
      for (const [k, v] of Object.entries(envDraft)) {
        if (v.trim()) updates[k] = v.trim();
      }
      await apiPut(withProfile(`/api/messaging/platforms/${encodeURIComponent(editingPlatform.id)}`, activeProfile), {
        enabled: true,
        env: updates,
      });
      setEditingPlatform(null);
      await refetch();
      toast.success(`已更新 ${editingPlatform.name}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleTestPlatform = async (id: string) => {
    try {
      const res = await apiPost<any>(withProfile(`/api/messaging/platforms/${encodeURIComponent(id)}/test`, activeProfile), {});
      toast.success(res?.message || '连通性测试通过');
    } catch (err) {
      toast.error(`测试失败：${(err as Error).message}`);
    }
  };

  const approvePairing = async (payload: Record<string, string>) => {
    try {
      await apiPost('/api/pairing/approve', payload);
      setCodeValue('');
      await refetchPairing();
      toast.success('已批准配对');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const revokePairing = async (platform: string, userId: string) => {
    try {
      await apiPost('/api/pairing/revoke', { platform, user_id: userId });
      await refetchPairing();
      toast.success('已撤销授权');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">消息平台、配对与 Webhook</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">管理 32 个消息通道的接入状态、设备配对批准与 Webhook 订阅</p>
        </div>
        <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface-2)] p-1 text-xs">
          {(
            [
              { id: 'platforms', label: `消息平台 (${platforms.length})`, icon: Radio },
              { id: 'pairing', label: '设备配对', icon: ShieldCheck },
              { id: 'webhooks', label: 'Webhooks', icon: Webhook },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1 font-medium cursor-pointer ${tab === t.id ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'platforms' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索飞书、Telegram、Discord、微信…"
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface-2)] p-1 text-xs">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'connected', label: '已连接' },
                  { id: 'disabled', label: '未启用' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1 cursor-pointer ${statusFilter === f.id ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)] font-medium' : 'text-[var(--text-muted)]'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <Button variant="ghost" size="icon" onClick={() => void refetch()}>
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            </Button>
          </div>

          {isLoading ? (
            <Skeleton className="h-60 w-full" />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {filteredPlatforms.map((p: any) => {
                const badge = getPlatformBadge(p);
                return (
                  <GlassCard
                    key={p.id}
                    interactive
                    padding="sm"
                    onClick={() => {
                      setEnvDraft({});
                      setEditingPlatform(p);
                    }}
                    className="flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{p.name || p.id}</div>
                      <div className="text-[11px] font-mono-code text-[var(--text-muted)] truncate">{p.id}</div>
                    </div>
                    <Badge tone={badge.tone} dot={badge.tone === 'ok'}>
                      {badge.label}
                    </Badge>
                  </GlassCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'pairing' && (
        <div className="space-y-4">
          <GlassCard className="space-y-3">
            <div className="text-sm font-semibold">通过 8 位一次性口令批准</div>
            <div className="flex flex-wrap gap-2">
              <Select
                value={codePlatform}
                onChange={setCodePlatform}
                variant="panel"
                className="w-32 rounded-xl text-xs"
                options={[
                  { value: 'telegram', label: 'telegram' },
                  { value: 'feishu', label: 'feishu' },
                  { value: 'discord', label: 'discord' },
                  { value: 'whatsapp', label: 'whatsapp' },
                ]}
              />
              <input
                value={codeValue}
                onChange={(e) => setCodeValue(e.target.value.toUpperCase())}
                placeholder="输入 8 位大写口令（如 EP8ZJ76M）"
                className="flex-1 min-w-[180px] h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-xs font-mono-code"
              />
              <Button
                variant="primary"
                size="sm"
                disabled={codeValue.trim().length < 4}
                onClick={() => void approvePairing({ platform: codePlatform, code: codeValue.trim() })}
              >
                批准
              </Button>
            </div>
          </GlassCard>

          <GlassCard className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">待审批请求 ({(pairingRes?.pending ?? []).length})</span>
              <Button variant="ghost" size="xs" onClick={() => void refetchPairing()}>刷新</Button>
            </div>
            {(pairingRes?.pending ?? []).length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-4">当前没有待审批请求</div>
            ) : (
              (pairingRes?.pending ?? []).map((req: any) => (
                <div key={req.request_id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2.5 text-xs">
                  <div>
                    <div className="font-semibold">{req.user_name || req.user_id}</div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-code">
                      {req.platform} · {req.request_id}
                    </div>
                  </div>
                  <Button variant="primary" size="xs" onClick={() => void approvePairing({ platform: req.platform, request_id: req.request_id })}>
                    <Check className="w-3 h-3" /> 批准
                  </Button>
                </div>
              ))
            )}
          </GlassCard>

          <GlassCard className="space-y-2.5">
            <div className="text-sm font-semibold">已授权用户 ({(pairingRes?.approved ?? []).length})</div>
            {(pairingRes?.approved ?? []).length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-3">暂无已授权记录</div>
            ) : (
              (pairingRes?.approved ?? []).map((u: any) => (
                <div key={`${u.platform}-${u.user_id}`} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 text-xs">
                  <div>
                    <span className="font-medium">{u.user_name || u.user_id}</span>
                    <span className="ml-2 text-[var(--text-muted)] font-mono-code">{u.platform}</span>
                    {u.approved_at && <span className="ml-2 text-[var(--text-muted)]">{formatRelativeTime(u.approved_at)}</span>}
                  </div>
                  <Button variant="ghost" size="xs" onClick={() => void revokePairing(u.platform, u.user_id)} className="text-[var(--err)]">
                    <X className="w-3 h-3" /> 撤销
                  </Button>
                </div>
              ))
            )}
          </GlassCard>
        </div>
      )}

      {tab === 'webhooks' && (
        <GlassCard className="space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold">Webhook 开关与订阅</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">允许外部事件通过签名 Webhook 唤醒 Hermes</div>
            </div>
            <Badge tone={webhooksRes?.enabled ? 'ok' : 'neutral'}>
              {webhooksRes?.enabled ? '已启用' : '未启用'}
            </Badge>
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  await apiPost(withProfile(webhooksRes?.enabled ? '/api/webhooks/disable' : '/api/webhooks/enable', activeProfile), {});
                  await refetchWebhooks();
                  toast.success('Webhook 状态已更新');
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }}
            >
              {webhooksRes?.enabled ? '停用 Webhooks' : '启用 Webhooks'}
            </Button>
          </div>
        </GlassCard>
      )}

      {/* Platform Config Modal */}
      <Modal
        open={Boolean(editingPlatform)}
        onClose={() => setEditingPlatform(null)}
        title={editingPlatform?.name || '平台配置'}
        subtitle={editingPlatform?.id}
        size="md"
        footer={
          <div className="flex w-full items-center justify-between">
            <Button variant="secondary" size="sm" onClick={() => editingPlatform && void handleTestPlatform(editingPlatform.id)}>
              测试连通性
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setEditingPlatform(null)}>取消</Button>
              <Button variant="primary" size="sm" loading={saving} onClick={() => void handleSavePlatform()}>保存更改</Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          {(editingPlatform?.env_vars ?? []).length === 0 ? (
            <div className="text-[var(--text-muted)]">该平台无须额外环境变量或通过网关配置管理。</div>
          ) : (
            (editingPlatform?.env_vars ?? []).map((v: any) => (
              <div key={v.key}>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-mono-code font-medium text-[var(--text-primary)]">{v.key}</label>
                  <Badge tone={v.is_set ? 'ok' : 'neutral'}>{v.is_set ? '已设置' : '未设置'}</Badge>
                </div>
                <input
                  type={v.is_password ? 'password' : 'text'}
                  value={envDraft[v.key] ?? ''}
                  onChange={(e) => setEnvDraft((p) => ({ ...p, [v.key]: e.target.value }))}
                  placeholder={v.is_set ? '已配置（留空保持不变）' : '输入新值…'}
                  className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-xs font-mono-code"
                />
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
