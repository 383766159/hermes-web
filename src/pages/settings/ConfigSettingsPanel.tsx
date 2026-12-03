import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, RotateCcw, Save, Search } from 'lucide-react';
import { apiGet, apiPut, withProfile } from '@/lib/api';
import { formatSafeValue } from '@/lib/format';
import {
  buildNestedPatch,
  formatFanoutSummary,
  readConfigPath,
  saveConfigPatch,
  useSettingsTarget,
} from '@/lib/settingsScope';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

interface SchemaField {
  type?: 'boolean' | 'number' | 'string' | 'select' | 'list' | 'object' | string;
  description?: string;
  category?: string;
  options?: string[];
  clearable?: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  all: '全部',
  general: '常规',
  agent: '智能体',
  terminal: '终端',
  display: '展示',
  delegation: '子智能体',
  memory: '记忆',
  compression: '压缩',
  security: '安全',
  browser: '浏览器',
  voice: '语音',
  tts: 'TTS',
  stt: 'STT',
  logging: '日志',
  discord: '消息平台',
  auxiliary: '辅助模型',
};

function mergeDeep(target: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = mergeDeep(out[k] as Record<string, unknown>, v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function ConfigSettingsPanel({ initialMode = 'structured' }: { initialMode?: 'structured' | 'yaml' }) {
  const { activeProfile, activeDisplayName, isGlobal, targetProfiles, saveLabel } = useSettingsTarget();
  const [mode, setMode] = useState<'structured' | 'yaml'>(initialMode);
  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [pendingEdits, setPendingEdits] = useState<Record<string, unknown>>({});
  const [savingStructured, setSavingStructured] = useState(false);

  const [rawYaml, setRawYaml] = useState('');
  const [dirty, setDirty] = useState(false);
  const [savingRaw, setSavingRaw] = useState(false);

  const { data: configObj, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['config-structured', activeProfile],
    queryFn: () => apiGet<Record<string, unknown>>(withProfile('/api/config', activeProfile)),
  });

  const { data: schemaRes, isLoading: schemaLoading } = useQuery({
    queryKey: ['config-schema', activeProfile],
    queryFn: () =>
      apiGet<{ fields?: Record<string, SchemaField>; category_order?: string[] }>(
        withProfile('/api/config/schema', activeProfile),
      ),
    staleTime: 120_000,
    enabled: mode === 'structured',
  });

  const { data: rawData, isLoading: rawLoading, refetch: refetchRaw } = useQuery({
    queryKey: ['config-raw', activeProfile],
    queryFn: () =>
      apiGet<{ yaml?: string; raw?: string; content?: string } | string>(
        withProfile('/api/config/raw', activeProfile),
      ),
    enabled: mode === 'yaml',
  });

  // Reset unsaved drafts when switching preview profile
  useEffect(() => {
    setPendingEdits({});
  }, [activeProfile]);

  useEffect(() => {
    if (rawData !== undefined) {
      const txt =
        typeof rawData === 'string'
          ? rawData
          : rawData?.yaml ?? rawData?.raw ?? rawData?.content ?? JSON.stringify(rawData, null, 2);
      setRawYaml(txt);
      setDirty(false);
    }
  }, [rawData]);

  const categories = useMemo(() => {
    const fields = schemaRes?.fields ?? {};
    const present = new Set<string>();
    Object.values(fields).forEach((f) => {
      if (f.category) present.add(f.category);
    });
    const order = schemaRes?.category_order ?? [];
    const ordered = order.filter((c) => present.has(c));
    const rest = Array.from(present)
      .filter((c) => !ordered.includes(c))
      .sort();
    return ['all', ...ordered, ...rest];
  }, [schemaRes]);

  const filteredFields = useMemo(() => {
    const fields = schemaRes?.fields ?? {};
    const q = search.trim().toLowerCase();
    return Object.entries(fields).filter(([key, meta]) => {
      if (category !== 'all' && meta.category !== category) return false;
      if (!q) return true;
      return (
        key.toLowerCase().includes(q) ||
        String(meta.description || '').toLowerCase().includes(q) ||
        String(meta.category || '').toLowerCase().includes(q)
      );
    });
  }, [schemaRes, category, search]);

  const dirtyKeys = Object.keys(pendingEdits);

  const handleSaveStructured = async () => {
    if (dirtyKeys.length === 0) return;
    setSavingStructured(true);
    try {
      let patch: Record<string, unknown> = {};
      for (const [dotKey, val] of Object.entries(pendingEdits)) {
        patch = mergeDeep(patch, buildNestedPatch(dotKey, val));
      }
      const res = await saveConfigPatch(targetProfiles, patch);
      setPendingEdits({});
      await refetch();
      const summary = formatFanoutSummary(`已保存 ${dirtyKeys.length} 项配置改动`, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error(`保存失败：${(err as Error).message}`);
    } finally {
      setSavingStructured(false);
    }
  };

  const handleSaveRaw = async () => {
    setSavingRaw(true);
    try {
      await apiPut(withProfile('/api/config/raw', activeProfile), { yaml: rawYaml, content: rawYaml });
      setDirty(false);
      await refetch();
      toast.success(`已保存 ${activeDisplayName} 的 config.yaml`);
    } catch (err) {
      toast.error(`保存失败：${(err as Error).message}`);
    } finally {
      setSavingRaw(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">高级配置 (config.yaml)</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {mode === 'structured'
              ? '同步官方 Schema 全部配置字段，支持搜索、在线修改与批量同步至全部智能体'
              : `直接编辑 ${activeDisplayName} 的原始 YAML 文件（为保护各智能体独立配置，原始 YAML 仅写入当前单个档案）`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-xl bg-[var(--bg-surface-2)] p-1 text-xs">
            <button
              type="button"
              onClick={() => setMode('structured')}
              className={`rounded-lg px-3 py-1 font-medium cursor-pointer ${
                mode === 'structured'
                  ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              全部配置项
            </button>
            <button
              type="button"
              onClick={() => setMode('yaml')}
              className={`rounded-lg px-3 py-1 font-medium cursor-pointer ${
                mode === 'yaml'
                  ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              原始 YAML
            </button>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              void refetch();
              if (mode === 'yaml') void refetchRaw();
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {mode === 'structured' ? (
        <div className="space-y-3">
          {/* Search + Save bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索任意配置键或说明（如 timeout、browser、memory、approval、stt）…"
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            {dirtyKeys.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => setPendingEdits({})}>
                  <RotateCcw className="w-3.5 h-3.5" /> 放弃 ({dirtyKeys.length})
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={savingStructured}
                  onClick={() => void handleSaveStructured()}
                >
                  <Save className="w-3.5 h-3.5" /> {saveLabel} ({dirtyKeys.length})
                </Button>
              </div>
            )}
          </div>

          {/* Category filter pills */}
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-full px-2.5 py-1 text-[11px] border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-strong)] font-medium'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {CATEGORY_LABELS[cat] || cat}
                </button>
              );
            })}
          </div>

          {isLoading || schemaLoading ? (
            <Skeleton className="h-72 w-full" />
          ) : filteredFields.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">没有匹配的配置字段</div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {filteredFields.map(([dotKey, meta]) => {
                const serverVal = readConfigPath(configObj, dotKey);
                const isModified = dotKey in pendingEdits;
                const currentVal = isModified ? pendingEdits[dotKey] : serverVal;
                const fieldType = meta.type || typeof currentVal;

                const updateVal = (val: unknown) => {
                  setPendingEdits((prev) => ({ ...prev, [dotKey]: val }));
                };

                return (
                  <div
                    key={dotKey}
                    className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 py-3 text-xs ${
                      isModified ? 'bg-[var(--accent-soft)]/35' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono-code font-semibold text-[var(--text-primary)]">{dotKey}</span>
                        {meta.category && (
                          <Badge tone="neutral">{CATEGORY_LABELS[meta.category] || meta.category}</Badge>
                        )}
                        {isModified && <Badge tone="warn">未保存</Badge>}
                      </div>
                      {meta.description && (
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-relaxed">
                          {meta.description}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center gap-2">
                      {fieldType === 'boolean' ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(currentVal)}
                          onClick={() => updateVal(!currentVal)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            Boolean(currentVal) ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                              Boolean(currentVal) ? 'translate-x-[18px]' : 'translate-x-[3px]'
                            }`}
                          />
                        </button>
                      ) : fieldType === 'select' && Array.isArray(meta.options) ? (
                        <Select
                          value={String(currentVal ?? '')}
                          onChange={(val) => updateVal(val)}
                          size="sm"
                          variant="panel"
                          align="right"
                          className="w-52"
                          options={[
                            ...(meta.clearable && !meta.options.includes('')
                              ? [{ value: '', label: '（留空）' }]
                              : []),
                            ...meta.options.map((opt) => ({
                              value: opt,
                              label: opt || '（默认 / 留空）',
                            })),
                          ]}
                        />
                      ) : fieldType === 'number' ? (
                        <input
                          type="number"
                          value={currentVal === null || currentVal === undefined ? '' : String(currentVal)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateVal(raw === '' ? null : Number(raw));
                          }}
                          className="h-8 w-36 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 text-xs tabular-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      ) : fieldType === 'list' || fieldType === 'object' || typeof currentVal === 'object' ? (
                        <span
                          className="font-mono-code text-[11px] text-[var(--text-muted)] max-w-[240px] truncate"
                          title={formatSafeValue(currentVal)}
                        >
                          {formatSafeValue(currentVal)}
                        </span>
                      ) : (
                        <input
                          value={String(currentVal ?? '')}
                          onChange={(e) => updateVal(e.target.value)}
                          className="h-8 w-52 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : rawLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <GlassCard padding="none" className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono-code text-[var(--text-secondary)]">config.yaml (@{activeProfile})</span>
              {isGlobal && <Badge tone="warn">仅保存当前单个档案</Badge>}
            </div>
            <Button variant="primary" size="xs" loading={savingRaw} disabled={!dirty} onClick={() => void handleSaveRaw()}>
              <Save className="w-3 h-3" /> 保存 YAML
            </Button>
          </div>
          <textarea
            value={rawYaml}
            onChange={(e) => {
              setRawYaml(e.target.value);
              setDirty(true);
            }}
            spellCheck={false}
            rows={24}
            className="w-full resize-y bg-[var(--code-bg)] p-4 text-xs font-mono-code leading-relaxed text-[var(--text-primary)] focus:outline-none"
          />
        </GlassCard>
      )}
    </div>
  );
}
