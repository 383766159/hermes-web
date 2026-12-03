import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Eye, EyeOff, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { apiGet, apiPost, withProfile } from '@/lib/api';
import {
  deleteEnvVarOnTargets,
  formatFanoutSummary,
  saveEnvVarOnTargets,
  useSettingsTarget,
} from '@/lib/settingsScope';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

interface EnvEntry {
  key: string;
  is_set: boolean;
  redacted_value?: string | null;
  description?: string;
  category?: string;
  is_password?: boolean;
  provider_label?: string;
}

export function KeysSettingsPanel() {
  const { activeProfile, isGlobal, targetProfiles, targetLabel } = useSettingsTarget();
  const [search, setSearch] = useState('');
  const [onlySet, setOnlySet] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [editModal, setEditModal] = useState<{ key: string; value: string; isNew?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);

  const { data: rawEnv, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['env-vars', activeProfile],
    queryFn: () => apiGet<Record<string, any>>(withProfile('/api/env', activeProfile)),
  });

  const rows = useMemo<EnvEntry[]>(() => {
    if (!rawEnv || typeof rawEnv !== 'object') return [];
    const q = search.trim().toLowerCase();
    return Object.entries(rawEnv)
      .map(([key, meta]) => ({ key, ...(meta && typeof meta === 'object' ? meta : {}) }))
      .filter((r) => {
        if (onlySet && !r.is_set) return false;
        if (!q) return true;
        return (
          r.key.toLowerCase().includes(q) ||
          String(r.description || '').toLowerCase().includes(q) ||
          String(r.provider_label || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(b.is_set) - Number(a.is_set) || a.key.localeCompare(b.key));
  }, [rawEnv, search, onlySet]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 68,
    overscan: 10,
  });

  const handleReveal = async (key: string) => {
    if (revealed[key]) {
      setRevealed((p) => {
        const c = { ...p };
        delete c[key];
        return c;
      });
      return;
    }
    try {
      const res = await apiPost<{ value?: string }>(withProfile('/api/env/reveal', activeProfile), { key });
      const val = res?.value ?? '';
      setRevealed((p) => ({ ...p, [key]: val }));
      setTimeout(() => {
        setRevealed((p) => {
          const c = { ...p };
          delete c[key];
          return c;
        });
      }, 30_000);
      toast.info('明文将在 30 秒后自动隐藏');
    } catch (err) {
      toast.error(`查看失败（限流 5 次/30 秒）：${(err as Error).message}`);
    }
  };

  const handleSaveKey = async () => {
    if (!editModal || !editModal.key.trim()) return;
    setSaving(true);
    try {
      const k = editModal.key.trim();
      const res = await saveEnvVarOnTargets(targetProfiles, k, editModal.value);
      setEditModal(null);
      await refetch();
      const summary = formatFanoutSummary(`已保存 ${k}`, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteKey = async (key: string) => {
    if (
      !window.confirm(
        isGlobal
          ? `确认从全部 ${targetProfiles.length} 个智能体删除密钥变量「${key}」？`
          : `确认删除密钥变量「${key}」？`,
      )
    ) {
      return;
    }
    try {
      const res = await deleteEnvVarOnTargets(targetProfiles, key);
      await refetch();
      const summary = formatFanoutSummary(`已删除 ${key}`, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">密钥与环境变量 (.env)</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            当前作用范围：{targetLabel} · 共 {rows.length} 项 · 明文查看受服务端审计与 5 次/30s 限流保护
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setEditModal({ key: '', value: '', isNew: true })}>
          <Plus className="w-3.5 h-3.5" /> 新增变量
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索变量名或服务商（如 OPENAI、ANTHROPIC、FEISHU）…"
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs focus:outline-none"
          />
        </div>
        <Button variant={onlySet ? 'primary' : 'secondary'} size="sm" onClick={() => setOnlySet((v) => !v)}>
          仅看已设置
        </Button>
        <Button variant="ghost" size="icon" onClick={() => void refetch()}>
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <div
          ref={listRef}
          className="h-[540px] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
        >
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
            {virtualizer.getVirtualItems().map((vRow) => {
              const item = rows[vRow.index];
              const plain = revealed[item.key];
              return (
                <div
                  key={item.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono-code font-semibold text-[var(--text-primary)] truncate">{item.key}</span>
                      <Badge tone={item.is_set ? 'ok' : 'neutral'}>{item.is_set ? '已设置' : '未设置'}</Badge>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
                      {plain ? (
                        <span className="font-mono-code text-[var(--text-primary)] select-all">{plain}</span>
                      ) : item.redacted_value ? (
                        <span className="font-mono-code">{item.redacted_value}</span>
                      ) : (
                        item.description || item.provider_label || '—'
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.is_set && (
                      <Button variant="ghost" size="icon" onClick={() => void handleReveal(item.key)} title={plain ? '隐藏' : '查看明文'}>
                        {plain ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </Button>
                    )}
                    <Button variant="secondary" size="xs" onClick={() => setEditModal({ key: item.key, value: '' })}>
                      {item.is_set ? '更新' : '设置'}
                    </Button>
                    {item.is_set && (
                      <Button variant="ghost" size="icon" onClick={() => void handleDeleteKey(item.key)} className="hover:text-[var(--err)]">
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Modal
        open={Boolean(editModal)}
        onClose={() => setEditModal(null)}
        title={editModal?.isNew ? '新增环境变量' : `设置 ${editModal?.key}`}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditModal(null)}>取消</Button>
            <Button variant="primary" loading={saving} disabled={!editModal?.key.trim()} onClick={() => void handleSaveKey()}>
              {isGlobal ? `同步写入全部智能体 (${targetProfiles.length})` : '保存写入 .env'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {editModal?.isNew && (
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">变量名 (KEY)</label>
              <input
                value={editModal.key}
                onChange={(e) => setEditModal((p) => (p ? { ...p, key: e.target.value.toUpperCase() } : p))}
                placeholder="MY_API_KEY"
                className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm font-mono-code"
              />
            </div>
          )}
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">值 (VALUE)</label>
            <input
              type="password"
              value={editModal?.value ?? ''}
              onChange={(e) => setEditModal((p) => (p ? { ...p, value: e.target.value } : p))}
              autoFocus={!editModal?.isNew}
              placeholder="输入新值…"
              className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm font-mono-code"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
