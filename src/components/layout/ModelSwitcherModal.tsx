import { useMemo, useState } from 'react';
import { Brain, Check, Cpu, RefreshCw, Search, Sparkles, Zap } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/EmptyState';
import { useModelInfo, useModelOptions, useProfileConfig, useProfiles } from '@/hooks/useGatewayQueries';
import { useUiStore } from '@/stores/uiStore';
import { apiPost, apiPut, withProfile } from '@/lib/api';
import { REASONING_EFFORT_OPTIONS, formatReasoningLabel, getProfileDisplayName, normalizeReasoningEffort } from '@/lib/profiles';
import { queryClient } from '@/lib/queryClient';
import { toast } from 'sonner';

export function ModelSwitcherModal() {
  const open = useUiStore((s) => s.modelPickerOpen);
  const setOpen = useUiStore((s) => s.setModelPickerOpen);
  const activeProfile = useUiStore((s) => s.activeProfile);

  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [savingReasoning, setSavingReasoning] = useState(false);

  const { data: profiles = [] } = useProfiles();
  const { data: info } = useModelInfo(activeProfile);
  const { data: profileConfig } = useProfileConfig(activeProfile);
  const { data: options, isLoading, refetch, isFetching } = useModelOptions(activeProfile, showAll);

  const profileObj = profiles.find((p) => p.name === activeProfile);
  const profileLabel = getProfileDisplayName(profileObj, activeProfile);
  const currentReasoning = normalizeReasoningEffort(
    (profileConfig?.agent as Record<string, unknown> | undefined)?.reasoning_effort ?? info?.reasoning_effort,
  );

  const currentModel = options?.model || info?.model || '';
  const currentProvider = options?.provider || info?.provider || '';

  const handleReasoningChange = async (nextVal: string) => {
    setSavingReasoning(true);
    try {
      await apiPut(withProfile('/api/config', activeProfile), {
        config: { agent: { reasoning_effort: nextVal } },
      });
      await queryClient.invalidateQueries({ queryKey: ['config-structured', activeProfile] });
      toast.success(`思考额度已设为：${formatReasoningLabel(nextVal, false)}`);
    } catch (err) {
      toast.error(`设置思考额度失败：${(err as Error).message}`);
    } finally {
      setSavingReasoning(false);
    }
  };

  const filteredProviders = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = options?.providers ?? [];
    return list
      .map((p) => {
        const models = q
          ? p.models.filter((m) => m.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q))
          : p.models;
        return { ...p, models };
      })
      .filter((p) => p.models.length > 0);
  }, [options, query]);

  const handleSelect = async (provider: string, model: string, confirmExpensive = false) => {
    const key = `${provider}:${model}`;
    setSwitching(key);
    try {
      await apiPost(withProfile('/api/model/set', activeProfile), {
        scope: 'main',
        provider,
        model,
        ...(confirmExpensive ? { confirm_expensive_model: true } : {}),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['model-info'] }),
        queryClient.invalidateQueries({ queryKey: ['model-options'] }),
      ]);
      toast.success(`已切换主模型：${model}`);
      setOpen(false);
    } catch (err: any) {
      const msg = String(err?.message ?? '');
      if (!confirmExpensive && msg.includes('confirm_expensive_model_required')) {
        const ok = window.confirm(`「${model}」属于高成本模型，确认切换吗？`);
        if (ok) {
          setSwitching(null);
          return void handleSelect(provider, model, true);
        }
      } else {
        toast.error(`切换模型失败：${msg}`);
      }
    } finally {
      setSwitching(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="选择主模型"
      subtitle={`当前智能体：${profileLabel} · 当前模型：${currentModel || '未配置'}`}
      size="md"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3.5 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
            <Brain className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>默认思考额度</span>
          </span>
          <Select
            value={currentReasoning}
            disabled={savingReasoning}
            onChange={(val) => void handleReasoningChange(val)}
            size="xs"
            align="right"
            ariaLabel="默认思考额度"
            className="w-36 font-medium"
            options={REASONING_EFFORT_OPTIONS.map((opt) => ({
              value: opt.value,
              label: opt.label,
            }))}
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索服务商或模型名称…"
              autoFocus
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <Button variant={showAll ? 'primary' : 'secondary'} size="sm" onClick={() => setShowAll((v) => !v)}>
            {showAll ? '全部服务商' : '仅已配置'}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => void refetch()} title="刷新目录">
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {isLoading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : filteredProviders.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-secondary)]">没有匹配的模型，试试开启「全部服务商」或修改关键词。</div>
        ) : (
          <div className="space-y-4 max-h-[54vh] overflow-y-auto pr-1">
            {filteredProviders.map((prov) => (
              <div key={prov.slug} className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-3.5 h-3.5 text-[var(--accent-strong)]" />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">{prov.name || prov.slug}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">{prov.slug}</span>
                  </div>
                  <Badge tone={prov.authenticated ? 'ok' : 'neutral'}>
                    {prov.authenticated ? '已认证' : '未配置密钥'}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 gap-1">
                  {prov.models.map((m) => {
                    const isActive = m === currentModel && (!currentProvider || prov.slug === currentProvider);
                    const caps = prov.capabilities?.[m];
                    const busy = switching === `${prov.slug}:${m}`;
                    return (
                      <button
                        key={`${prov.slug}:${m}`}
                        type="button"
                        disabled={Boolean(switching)}
                        onClick={() => void handleSelect(prov.slug, m)}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer ${
                          isActive
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--text-primary)]'
                            : 'bg-[var(--bg-surface)]/70 border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="text-sm font-medium truncate">{m}</span>
                          {caps?.reasoning && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-purple-500/15 px-1.5 py-0.5 text-[10px] text-purple-400">
                              <Sparkles className="w-2.5 h-2.5" /> 推理
                            </span>
                          )}
                          {caps?.fast && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-400">
                              <Zap className="w-2.5 h-2.5" /> Fast
                            </span>
                          )}
                        </div>
                        <div className="shrink-0 flex items-center gap-2">
                          {busy ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent-strong)]" />
                          ) : isActive ? (
                            <Check className="w-4 h-4 text-[var(--accent-strong)]" />
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
