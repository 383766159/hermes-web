import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCircle2, Eye, EyeOff, Pencil, Plus, RefreshCw, RotateCcw, Save, Search, Sparkles, Trash2 } from 'lucide-react';
import { queryClient } from '@/lib/queryClient';
import { cn } from '@/lib/cn';
import { useModelInfo, useModelOptions, useProfileConfig } from '@/hooks/useGatewayQueries';
import { apiDel, apiGet, apiPost, withProfile } from '@/lib/api';
import { asList } from '@/lib/format';
import { REASONING_EFFORT_OPTIONS, formatReasoningLabel, normalizeReasoningEffort } from '@/lib/profiles';
import {
  formatFanoutSummary,
  saveConfigPatch,
  saveModelAssignment,
  useSettingsTarget,
} from '@/lib/settingsScope';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

interface AuxTaskRow {
  task: string;
  provider: string;
  model: string;
  base_url?: string;
  reasoning_effort?: string | null;
  label?: string;
  hint?: string;
  plugin?: string;
  local_endpoint?: boolean;
}

const AUX_SLOT_LABELS: Record<string, { label: string; hint: string }> = {
  vision: { label: '视觉理解 (vision)', hint: '解析截图与图片附件内容' },
  compression: { label: '上下文压缩 (compression)', hint: '长对话历史摘要与压缩' },
  approval: { label: '智能审批评估 (approval)', hint: '评估高风险终端命令的安全性' },
  title_generation: { label: '会话标题生成 (title_generation)', hint: '自动总结生成侧边栏会话标题' },
  review: { label: '代码审查 (review)', hint: '执行 /review 审查任务' },
  mcp: { label: 'MCP 辅助 (mcp)', hint: 'MCP 工具调用摘要与预处理' },
  voice_chat: { label: '语音对话 (voice_chat)', hint: '实时语音交互对话' },
  curator: { label: '技能与记忆整理 (curator)', hint: '自动沉淀技能与提炼记忆' },
  profile_describer: { label: '档案摘要 (profile_describer)', hint: '自动生成智能体简介' },
  triage_specifier: { label: '任务分诊 (triage_specifier)', hint: '拆解与分派复杂需求' },
  kanban_decomposer: { label: '看板拆解 (kanban_decomposer)', hint: '把目标拆解为看板卡片' },
};

export function ModelsSettingsPanel({
  view = 'main',
}: {
  view?: 'main' | 'fallback' | 'aux' | 'delegation' | 'endpoints';
}) {
  const { activeProfile, isGlobal, targetProfiles, applyLabel, saveLabel } = useSettingsTarget();

  const { data: info } = useModelInfo(activeProfile);
  const { data: configObj } = useProfileConfig(activeProfile);
  const { data: options, isLoading, refetch } = useModelOptions(activeProfile, false);
  const { data: endpoints = [], refetch: refetchEp } = useQuery({
    queryKey: ['custom-endpoints', activeProfile],
    queryFn: async () =>
      asList<any>(await apiGet(withProfile('/api/providers/custom-endpoints', activeProfile)), 'endpoints', 'items'),
    enabled: view === 'endpoints',
  });
  const {
    data: auxData,
    isLoading: auxLoading,
    refetch: refetchAux,
  } = useQuery({
    queryKey: ['model-aux', activeProfile],
    queryFn: () =>
      apiGet<{ tasks?: AuxTaskRow[]; main?: { provider?: string; model?: string } }>(
        withProfile('/api/model/auxiliary', activeProfile),
      ),
    enabled: view === 'aux',
  });

  const providers = options?.providers ?? [];

  // ---- Main model state ----
  const [selectedProvider, setSelectedProvider] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [reasoningEffort, setReasoningEffort] = useState('');
  const [savingReasoning, setSavingReasoning] = useState(false);
  const [ctxOverride, setCtxOverride] = useState('0');
  const [applying, setApplying] = useState(false);

  // ---- Fallback model state ----
  const [fbProvider, setFbProvider] = useState('');
  const [fbModel, setFbModel] = useState('');
  const [fbResetSec, setFbResetSec] = useState('300');
  const [savingFallback, setSavingFallback] = useState(false);

  // ---- Aux model drafts ----
  const [auxDrafts, setAuxDrafts] = useState<
    Record<string, { provider: string; model: string; reasoning_effort: string }>
  >({});
  const [savingAuxTask, setSavingAuxTask] = useState<string | null>(null);

  // ---- Delegation state ----
  const [delProvider, setDelProvider] = useState('');
  const [delModel, setDelModel] = useState('');
  const [delReasoning, setDelReasoning] = useState('');
  const [delMaxIter, setDelMaxIter] = useState('50');
  const [savingDelegation, setSavingDelegation] = useState(false);

  // ---- Custom endpoint modal state ----
  const [epOpen, setEpOpen] = useState(false);
  const [epEditingId, setEpEditingId] = useState<string | null>(null);
  const [epName, setEpName] = useState('');
  const [epUrl, setEpUrl] = useState('');
  const [epKey, setEpKey] = useState('');
  const [epShowKey, setEpShowKey] = useState(false);
  const [epApiMode, setEpApiMode] = useState('');
  const [epModel, setEpModel] = useState('');
  const [epDiscovered, setEpDiscovered] = useState<string[]>([]);
  const [epModelDetails, setEpModelDetails] = useState<Array<{ id: string; canonical_model?: string; reasoning_effort?: string }>>([]);
  const [epSelectedModels, setEpSelectedModels] = useState<string[]>([]);
  const [epModelFilter, setEpModelFilter] = useState('');
  const [epDiscoverFlag, setEpDiscoverFlag] = useState(true);
  const [epMakeDefault, setEpMakeDefault] = useState(true);
  const [epProbing, setEpProbing] = useState(false);
  const [epProbeStatus, setEpProbeStatus] = useState<{ ok: boolean; message: string; transport?: string } | null>(null);
  const [savingEp, setSavingEp] = useState(false);
  const [activatingEpId, setActivatingEpId] = useState<string | null>(null);

  const serverReasoningRaw =
    (configObj?.agent as Record<string, unknown> | undefined)?.reasoning_effort ?? info?.reasoning_effort;
  const serverReasoning = normalizeReasoningEffort(serverReasoningRaw);
  const serverCtxLength =
    typeof configObj?.model_context_length === 'number'
      ? Number(configObj.model_context_length)
      : typeof (configObj?.model as Record<string, unknown> | undefined)?.context_length === 'number'
        ? Number((configObj?.model as Record<string, unknown>).context_length)
        : info?.config_context_length ?? 0;

  useEffect(() => {
    const prov = options?.provider || info?.provider || providers[0]?.slug || '';
    const mod = options?.model || info?.model || '';
    setSelectedProvider(prov);
    setSelectedModel(mod);
  }, [options?.provider, options?.model, info?.provider, info?.model, activeProfile]);

  useEffect(() => {
    setReasoningEffort(serverReasoning);
  }, [serverReasoning, activeProfile]);

  useEffect(() => {
    setCtxOverride(String(serverCtxLength ?? 0));
  }, [serverCtxLength, activeProfile]);

  // Sync fallback state from config
  useEffect(() => {
    const fm = (configObj?.fallback_model ?? {}) as Record<string, unknown>;
    const fb = (configObj?.fallback ?? {}) as Record<string, unknown>;
    setFbProvider(typeof fm.provider === 'string' ? fm.provider : '');
    setFbModel(typeof fm.model === 'string' ? fm.model : '');
    setFbResetSec(String(typeof fb.min_switch_reset_seconds === 'number' ? fb.min_switch_reset_seconds : 300));
  }, [configObj, activeProfile]);

  // Sync delegation state from config
  useEffect(() => {
    const del = (configObj?.delegation ?? {}) as Record<string, unknown>;
    setDelProvider(typeof del.provider === 'string' ? del.provider : '');
    setDelModel(typeof del.model === 'string' ? del.model : '');
    setDelReasoning(normalizeReasoningEffort(del.reasoning_effort));
    setDelMaxIter(String(typeof del.max_iterations === 'number' ? del.max_iterations : 50));
  }, [configObj, activeProfile]);

  // Sync auxiliary drafts
  useEffect(() => {
    const tasks = auxData?.tasks ?? [];
    const next: Record<string, { provider: string; model: string; reasoning_effort: string }> = {};
    for (const t of tasks) {
      next[t.task] = {
        provider: t.provider || 'auto',
        model: t.model || '',
        reasoning_effort: normalizeReasoningEffort(t.reasoning_effort),
      };
    }
    setAuxDrafts(next);
  }, [auxData, activeProfile]);

  const modelsForProvider = (slug: string, currentVal?: string) => {
    const found = providers.find((p) => p.slug === slug);
    const list = found?.models ?? [];
    if (currentVal && !list.includes(currentVal)) return [currentVal, ...list];
    return list;
  };

  const activeProviderModels = useMemo(
    () => modelsForProvider(selectedProvider, selectedModel),
    [providers, selectedProvider, selectedModel],
  );

  // ---- Handlers ----

  const handleReasoningChange = async (nextVal: string) => {
    const prev = reasoningEffort;
    setReasoningEffort(nextVal);
    setSavingReasoning(true);
    try {
      const res = await saveConfigPatch(targetProfiles, { agent: { reasoning_effort: nextVal } });
      const summary = formatFanoutSummary(`默认思考额度已设为：${formatReasoningLabel(nextVal, false)}`, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      setReasoningEffort(prev);
      toast.error(`保存思考额度失败：${(err as Error).message}`);
    } finally {
      setSavingReasoning(false);
    }
  };

  const handleContextSave = async () => {
    const numCtx = Number(ctxOverride);
    if (!Number.isFinite(numCtx) || numCtx < 0) return;
    if (!isGlobal && numCtx === serverCtxLength) return;
    try {
      const res = await saveConfigPatch(targetProfiles, { model_context_length: numCtx });
      const label = numCtx === 0 ? '已恢复自动检测上下文窗口' : `已覆盖上下文窗口为 ${numCtx.toLocaleString()}`;
      const summary = formatFanoutSummary(label, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error(`保存上下文窗口失败：${(err as Error).message}`);
    }
  };

  const handleApplyMain = async (confirmExpensive = false) => {
    if (!selectedProvider || !selectedModel) return;
    setApplying(true);
    try {
      const res = await saveModelAssignment(targetProfiles, {
        scope: 'main',
        provider: selectedProvider,
        model: selectedModel,
        ...(confirmExpensive ? { confirm_expensive_model: true } : {}),
      });
      if (res.confirmRequired) {
        const ok = window.confirm(
          res.confirmMessage || `「${selectedModel}」属于高成本模型，确认切换吗？`,
        );
        if (ok) {
          setApplying(false);
          return void handleApplyMain(true);
        }
        return;
      }
      const numCtx = Number(ctxOverride);
      if (Number.isFinite(numCtx) && numCtx >= 0 && (isGlobal || numCtx !== serverCtxLength)) {
        await saveConfigPatch(targetProfiles, { model_context_length: numCtx }).catch(() => undefined);
      }
      const summary = formatFanoutSummary(`已应用主模型：${selectedModel}`, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err: any) {
      if (!confirmExpensive && String(err?.message).includes('confirm_expensive_model_required')) {
        if (window.confirm(`「${selectedModel}」属于高成本模型，确认切换吗？`)) {
          setApplying(false);
          return void handleApplyMain(true);
        }
      } else {
        toast.error(`应用失败：${(err as Error).message}`);
      }
    } finally {
      setApplying(false);
    }
  };

  const handleSaveFallback = async (clear = false) => {
    setSavingFallback(true);
    try {
      const resetNum = Math.max(0, Number(fbResetSec) || 300);
      const patch = clear
        ? { fallback_model: { provider: '', model: '' }, fallback: { min_switch_reset_seconds: resetNum } }
        : {
            fallback_model: { provider: fbProvider.trim(), model: fbModel.trim() },
            fallback: { min_switch_reset_seconds: resetNum },
          };
      const res = await saveConfigPatch(targetProfiles, patch);
      if (clear) {
        setFbProvider('');
        setFbModel('');
      }
      const summary = formatFanoutSummary(clear ? '已清除备用模型' : '已保存备用模型配置', res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error(`保存备用模型失败：${(err as Error).message}`);
    } finally {
      setSavingFallback(false);
    }
  };

  const handleSaveAuxSlot = async (task: string, resetToAuto = false) => {
    const draft = auxDrafts[task] ?? { provider: 'auto', model: '', reasoning_effort: '' };
    const provider = resetToAuto ? 'auto' : draft.provider || 'auto';
    const model = resetToAuto || provider === 'auto' ? '' : draft.model.trim();
    setSavingAuxTask(task);
    try {
      const res = await saveModelAssignment(targetProfiles, {
        scope: 'auxiliary',
        task,
        provider,
        model,
        reasoning_effort: resetToAuto ? '' : draft.reasoning_effort,
        confirm_expensive_model: true,
      });
      if (resetToAuto) {
        setAuxDrafts((prev) => ({ ...prev, [task]: { provider: 'auto', model: '', reasoning_effort: '' } }));
      }
      await refetchAux();
      const summary = formatFanoutSummary(
        resetToAuto ? `已将 ${task} 恢复跟随主模型` : `已保存辅助模型：${task}`,
        res,
      );
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error(`保存辅助模型失败：${(err as Error).message}`);
    } finally {
      setSavingAuxTask(null);
    }
  };

  const handleSaveDelegation = async () => {
    setSavingDelegation(true);
    try {
      const maxIter = Math.max(1, Math.min(2000, Number(delMaxIter) || 50));
      const res = await saveConfigPatch(targetProfiles, {
        delegation: {
          provider: delProvider.trim(),
          model: delProvider.trim() ? delModel.trim() : '',
          reasoning_effort: delReasoning,
          max_iterations: maxIter,
        },
      });
      const summary = formatFanoutSummary('已保存子智能体配置', res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error(`保存子智能体配置失败：${(err as Error).message}`);
    } finally {
      setSavingDelegation(false);
    }
  };

  const openNewEndpointModal = () => {
    setEpEditingId(null);
    setEpName('');
    setEpUrl('');
    setEpKey('');
    setEpShowKey(false);
    setEpApiMode('');
    setEpModel('');
    setEpDiscovered([]);
    setEpModelDetails([]);
    setEpSelectedModels([]);
    setEpModelFilter('');
    setEpDiscoverFlag(true);
    setEpMakeDefault(true);
    setEpProbeStatus(null);
    setEpOpen(true);
  };

  const openEditEndpointModal = (ep: any) => {
    const id = ep.id || ep.slug || ep.name || '';
    const existingModels: string[] = Array.isArray(ep.models)
      ? ep.models.map((m: any) => (typeof m === 'string' ? m : m?.id)).filter(Boolean)
      : [];
    const defaultM = String(ep.model || ep.default_model || existingModels[0] || '');
    const merged = defaultM && !existingModels.includes(defaultM) ? [defaultM, ...existingModels] : existingModels;
    setEpEditingId(id);
    setEpName(String(ep.name || id));
    setEpUrl(String(ep.base_url || ep.api_url || ''));
    setEpKey('');
    setEpShowKey(false);
    setEpApiMode(String(ep.api_mode || ''));
    setEpModel(defaultM);
    setEpDiscovered(merged);
    setEpModelDetails([]);
    setEpSelectedModels(merged);
    setEpModelFilter('');
    setEpDiscoverFlag(ep.discover_models !== false);
    setEpMakeDefault(Boolean(ep.is_current));
    setEpProbeStatus(null);
    setEpOpen(true);
  };

  const handleProbeEndpoint = async () => {
    if (!epUrl.trim()) {
      toast.error('请先填写 Base URL');
      return;
    }
    setEpProbing(true);
    setEpProbeStatus(null);
    try {
      const res = await apiPost<{
        ok?: boolean;
        reachable?: boolean;
        message?: string;
        models?: string[];
        model_details?: Array<{ id: string; canonical_model?: string; reasoning_effort?: string }>;
        transport_checked?: string;
        resolved_base_url?: string;
      }>('/api/providers/custom-endpoints/validate', {
        id: epEditingId || undefined,
        name: epName.trim() || 'custom',
        base_url: epUrl.trim(),
        api_key: epKey.trim(),
        api_mode: epApiMode || undefined,
        model: epModel.trim(),
      });

      if (res?.resolved_base_url && res.resolved_base_url !== epUrl.trim()) {
        setEpUrl(res.resolved_base_url);
      }

      const foundIds = Array.isArray(res?.models) ? res.models.filter(Boolean) : [];
      const details = Array.isArray(res?.model_details) ? res.model_details : [];

      if (foundIds.length > 0) {
        setEpDiscovered(foundIds);
        setEpModelDetails(details);
        // Preserve already-picked models if any overlap, otherwise select all discovered models (up to 60)
        setEpSelectedModels((prev) => {
          const kept = prev.filter((id) => foundIds.includes(id));
          return kept.length > 0 ? kept : foundIds;
        });
        if (!epModel.trim() || !foundIds.includes(epModel.trim())) {
          setEpModel(foundIds[0]);
        }
        setEpProbeStatus({
          ok: res?.ok !== false,
          message:
            res?.ok === false && res?.message
              ? res.message
              : `已从上游拉取 ${foundIds.length} 个模型${res?.transport_checked ? `（协议：${res.transport_checked}）` : ''}`,
          transport: res?.transport_checked,
        });
        toast.success(`成功获取 ${foundIds.length} 个上游模型`);
      } else {
        const rawMsg = res?.message || '上游未返回模型列表，可手动输入模型 ID 保存';
        const friendlyMsg =
          epEditingId && !epKey.trim() && /rejected|401|403/i.test(rawMsg)
            ? '出于安全原因编辑时不回显已存密钥；如需重新从上游拉取模型，请先填入 API Key。'
            : rawMsg;
        setEpProbeStatus({
          ok: false,
          message: friendlyMsg,
        });
      }
    } catch (err) {
      const msg = (err as Error).message || '探测上游失败';
      setEpProbeStatus({ ok: false, message: msg });
      toast.error(`拉取模型失败：${msg}`);
    } finally {
      setEpProbing(false);
    }
  };

  const toggleEpModelSelection = (id: string) => {
    setEpSelectedModels((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      if (!exists && !epModel.trim()) setEpModel(id);
      if (exists && epModel === id && next.length > 0) setEpModel(next[0]);
      return next;
    });
  };

  const handleSaveEndpoint = async () => {
    const resolvedModel = epModel.trim() || epSelectedModels[0] || '';
    if (!epName.trim() || !epUrl.trim()) return;
    if (!resolvedModel) {
      toast.error('请先点击「拉取上游模型」选择一个模型，或手动输入默认模型 ID');
      return;
    }
    const modelsToSave = Array.from(new Set([...epSelectedModels, resolvedModel])).filter(Boolean);
    setSavingEp(true);
    try {
      const settled = await Promise.allSettled(
        targetProfiles.map((prof) =>
          apiPost(withProfile('/api/providers/custom-endpoints', prof), {
            ...(epEditingId ? { id: epEditingId } : {}),
            name: epName.trim(),
            base_url: epUrl.trim(),
            ...(epKey.trim() ? { api_key: epKey.trim() } : {}),
            model: resolvedModel,
            models: modelsToSave,
            ...(epModelDetails.length > 0 ? { model_details: epModelDetails } : {}),
            ...(epApiMode ? { api_mode: epApiMode } : {}),
            discover_models: epDiscoverFlag,
            make_default: epMakeDefault,
          }),
        ),
      );
      const okCount = settled.filter((r) => r.status === 'fulfilled').length;
      if (okCount === 0) {
        const firstErr = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
        throw new Error(firstErr?.reason?.message || '保存自定义端点失败');
      }
      setEpOpen(false);
      await Promise.all([
        refetchEp(),
        refetch(),
        queryClient.invalidateQueries({ queryKey: ['model-info'] }),
        queryClient.invalidateQueries({ queryKey: ['model-options'] }),
      ]);
      toast.success(
        isGlobal
          ? `已保存自定义端点（同步 ${okCount}/${targetProfiles.length} 个智能体 · ${modelsToSave.length} 个模型）`
          : `已保存自定义端点（含 ${modelsToSave.length} 个模型${epMakeDefault ? '，已设为默认' : ''}）`,
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingEp(false);
    }
  };

  const handleActivateEndpoint = async (id: string, name: string) => {
    setActivatingEpId(id);
    try {
      const settled = await Promise.allSettled(
        targetProfiles.map((prof) =>
          apiPost(withProfile(`/api/providers/custom-endpoints/${encodeURIComponent(id)}/activate`, prof), {}),
        ),
      );
      const okCount = settled.filter((r) => r.status === 'fulfilled').length;
      if (okCount === 0) {
        const firstErr = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
        throw new Error(firstErr?.reason?.message || '激活失败');
      }
      await Promise.all([
        refetchEp(),
        refetch(),
        queryClient.invalidateQueries({ queryKey: ['model-info'] }),
        queryClient.invalidateQueries({ queryKey: ['model-options'] }),
      ]);
      toast.success(
        isGlobal
          ? `已将「${name}」设为默认端点（同步 ${okCount}/${targetProfiles.length} 个智能体）`
          : `已将「${name}」设为当前默认模型端点`,
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setActivatingEpId(null);
    }
  };

  const handleDeleteEndpoint = async (id: string) => {
    if (!window.confirm(isGlobal ? `确认从全部 ${targetProfiles.length} 个智能体删除该端点？` : '确认删除该自定义端点？')) {
      return;
    }
    try {
      await Promise.allSettled(
        targetProfiles.map((prof) =>
          apiDel(withProfile(`/api/providers/custom-endpoints/${encodeURIComponent(id)}`, prof)),
        ),
      );
      await Promise.all([
        refetchEp(),
        refetch(),
        queryClient.invalidateQueries({ queryKey: ['model-options'] }),
      ]);
      toast.success('已删除自定义端点');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  // ==================== VIEW: 备用模型 ====================
  if (view === 'fallback') {
    const fbModels = modelsForProvider(fbProvider, fbModel);
    return (
      <div className="space-y-6 max-w-[840px]">
        <p className="text-xs text-[var(--text-muted)]">
          当主模型触发限流、超时或服务不可用时，自动切换至备用模型继续回复，保障服务不断线。
        </p>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">备用提供方</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">留空表示不启用自动故障切换。</p>
            </div>
            <Select
              value={fbProvider}
              onChange={(nextP) => {
                setFbProvider(nextP);
                const firstM = providers.find((p) => p.slug === nextP)?.models?.[0] ?? '';
                setFbModel(nextP ? firstM : '');
              }}
              align="right"
              className="w-full sm:w-72"
              options={[
                { value: '', label: '不启用备用模型' },
                ...providers.map((p) => ({
                  value: p.slug,
                  label: p.name && p.name !== p.slug ? `${p.slug} (${p.name})` : p.slug,
                })),
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <label className="text-sm font-medium text-[var(--text-primary)]">备用模型</label>
            {fbProvider && fbModels.length > 0 ? (
              <Select
                value={fbModel}
                onChange={setFbModel}
                align="right"
                className="w-full sm:w-72"
                options={fbModels.map((m) => ({ value: m, label: m }))}
              />
            ) : (
              <input
                value={fbModel}
                disabled={!fbProvider}
                onChange={(e) => setFbModel(e.target.value)}
                placeholder={fbProvider ? '输入模型名称' : '请先选择提供方'}
                className="h-9 w-full sm:w-72 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-50"
              />
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">切回主模型最短冷却（秒）</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                对应 <code className="font-mono-code">fallback.min_switch_reset_seconds</code>，冷却后自动尝试恢复主模型。
              </p>
            </div>
            <input
              type="number"
              min={0}
              value={fbResetSec}
              onChange={(e) => setFbResetSec(e.target.value)}
              className="h-9 w-full sm:w-36 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            {(fbProvider || fbModel) && (
              <Button variant="ghost" size="sm" disabled={savingFallback} onClick={() => void handleSaveFallback(true)}>
                <RotateCcw className="w-3.5 h-3.5" /> 清除备用
              </Button>
            )}
            <Button variant="primary" size="sm" loading={savingFallback} onClick={() => void handleSaveFallback(false)}>
              <Save className="w-3.5 h-3.5" /> {saveLabel}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== VIEW: 辅助模型 (FULL EDITABLE) ====================
  if (view === 'aux') {
    const tasks = auxData?.tasks ?? [];
    return (
      <div className="space-y-4 max-w-[900px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-muted)]">
            为压缩、视觉、审批、标题生成等后台子任务指定独立轻量模型，避免消耗主模型额度；设为「跟随主模型」则自动复用主模型。
          </p>
          {auxData?.main?.model && (
            <Badge tone="neutral">
              当前主模型：{auxData.main.provider}/{auxData.main.model}
            </Badge>
          )}
        </div>

        {auxLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : tasks.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">暂无可配置的辅助任务槽位。</div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {tasks.map((slot) => {
              const meta = AUX_SLOT_LABELS[slot.task];
              const draft = auxDrafts[slot.task] ?? {
                provider: slot.provider || 'auto',
                model: slot.model || '',
                reasoning_effort: normalizeReasoningEffort(slot.reasoning_effort),
              };
              const isAuto = !draft.provider || draft.provider === 'auto';
              const slotModels = isAuto ? [] : modelsForProvider(draft.provider, draft.model);
              const busy = savingAuxTask === slot.task;

              return (
                <div key={slot.task} className="p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {slot.label || meta?.label || slot.task}
                        </span>
                        {slot.plugin && <Badge tone="neutral">{slot.plugin}</Badge>}
                      </div>
                      {(slot.hint || meta?.hint) && (
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{slot.hint || meta?.hint}</p>
                      )}
                    </div>
                    <Badge tone={slot.provider && slot.provider !== 'auto' ? 'ok' : 'neutral'}>
                      {slot.provider && slot.provider !== 'auto'
                        ? `${slot.provider} / ${slot.model || 'default'}`
                        : '跟随主模型 (auto)'}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={draft.provider}
                      onChange={(nextP) => {
                        const firstM = nextP === 'auto' ? '' : providers.find((p) => p.slug === nextP)?.models?.[0] ?? '';
                        setAuxDrafts((prev) => ({
                          ...prev,
                          [slot.task]: { ...draft, provider: nextP, model: firstM },
                        }));
                      }}
                      size="sm"
                      variant="panel"
                      className="w-40"
                      options={[
                        { value: 'auto', label: '跟随主模型 (auto)' },
                        ...providers.map((p) => ({ value: p.slug, label: p.slug })),
                      ]}
                    />

                    {!isAuto && (
                      <>
                        {slotModels.length > 0 ? (
                          <Select
                            value={draft.model}
                            onChange={(val) =>
                              setAuxDrafts((prev) => ({
                                ...prev,
                                [slot.task]: { ...draft, model: val },
                              }))
                            }
                            size="sm"
                            variant="panel"
                            className="min-w-[180px] flex-1 sm:flex-none"
                            options={slotModels.map((m) => ({ value: m, label: m }))}
                          />
                        ) : (
                          <input
                            value={draft.model}
                            onChange={(e) =>
                              setAuxDrafts((prev) => ({
                                ...prev,
                                [slot.task]: { ...draft, model: e.target.value },
                              }))
                            }
                            placeholder="模型名"
                            className="h-8 w-48 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 text-xs text-[var(--text-primary)]"
                          />
                        )}

                        <Select
                          value={draft.reasoning_effort}
                          onChange={(val) =>
                            setAuxDrafts((prev) => ({
                              ...prev,
                              [slot.task]: { ...draft, reasoning_effort: val },
                            }))
                          }
                          size="sm"
                          variant="panel"
                          title="该辅助任务的思考额度"
                          selectedLabel={`思考：${formatReasoningLabel(draft.reasoning_effort, true)}`}
                          className="w-28"
                          options={REASONING_EFFORT_OPTIONS.map((opt) => ({
                            value: opt.value,
                            label: opt.label,
                          }))}
                        />
                      </>
                    )}

                    <div className="flex items-center gap-1.5 ml-auto">
                      {slot.provider && slot.provider !== 'auto' && (
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={busy}
                          onClick={() => void handleSaveAuxSlot(slot.task, true)}
                        >
                          恢复自动
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="xs"
                        loading={busy}
                        onClick={() => void handleSaveAuxSlot(slot.task, false)}
                      >
                        {isGlobal ? `应用全部 (${targetProfiles.length})` : '应用'}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ==================== VIEW: 子智能体 (DELEGATION) ====================
  if (view === 'delegation') {
    const delModels = delProvider ? modelsForProvider(delProvider, delModel) : [];
    return (
      <div className="space-y-6 max-w-[840px]">
        <p className="text-xs text-[var(--text-muted)]">
          配置 <code className="font-mono-code">delegate_task</code> 派生子智能体时使用的模型、思考额度与单次最大迭代轮次。
        </p>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">子智能体提供方</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">留空则默认继承父会话的主模型提供方。</p>
            </div>
            <Select
              value={delProvider}
              onChange={(nextP) => {
                setDelProvider(nextP);
                const firstM = nextP ? providers.find((p) => p.slug === nextP)?.models?.[0] ?? '' : '';
                setDelModel(firstM);
              }}
              align="right"
              className="w-full sm:w-72"
              options={[
                { value: '', label: '继承父会话主模型' },
                ...providers.map((p) => ({
                  value: p.slug,
                  label: p.name && p.name !== p.slug ? `${p.slug} (${p.name})` : p.slug,
                })),
              ]}
            />
          </div>

          {delProvider && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <label className="text-sm font-medium text-[var(--text-primary)]">子智能体模型</label>
              {delModels.length > 0 ? (
                <Select
                  value={delModel}
                  onChange={setDelModel}
                  align="right"
                  className="w-full sm:w-72"
                  options={delModels.map((m) => ({ value: m, label: m }))}
                />
              ) : (
                <input
                  value={delModel}
                  onChange={(e) => setDelModel(e.target.value)}
                  placeholder="输入模型名称"
                  className="h-9 w-full sm:w-72 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm text-[var(--text-primary)]"
                />
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">子智能体思考额度</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">控制子智能体推理强度（auto 跟随主配置）。</p>
            </div>
            <Select
              value={delReasoning}
              onChange={setDelReasoning}
              align="right"
              className="w-full sm:w-48"
              options={REASONING_EFFORT_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">最大迭代轮次 (max_iterations)</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">单个子智能体任务最多允许执行的工具调用轮次。</p>
            </div>
            <input
              type="number"
              min={1}
              max={2000}
              value={delMaxIter}
              onChange={(e) => setDelMaxIter(e.target.value)}
              className="h-9 w-full sm:w-36 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" size="sm" loading={savingDelegation} onClick={() => void handleSaveDelegation()}>
              <Save className="w-3.5 h-3.5" /> {saveLabel}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== VIEW: 自定义端点 ====================
  if (view === 'endpoints') {
    const filteredDiscovered = epModelFilter.trim()
      ? epDiscovered.filter((id) => id.toLowerCase().includes(epModelFilter.trim().toLowerCase()))
      : epDiscovered;
    const defaultSelectOptions = Array.from(new Set([...epSelectedModels, ...epDiscovered, epModel].filter(Boolean)));

    return (
      <div className="space-y-4 max-w-[900px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-secondary)]">
            配置自建或第三方 OpenAI / Anthropic 兼容中转接口，支持自动从上游拉取模型列表并勾选同步。
          </p>
          <Button variant="primary" size="sm" onClick={openNewEndpointModal}>
            <Plus className="w-3.5 h-3.5" /> 添加自定义端点
          </Button>
        </div>

        {endpoints.length === 0 ? (
          <GlassCard className="py-10 text-center text-xs text-[var(--text-muted)]">
            暂无自定义端点，点击右上角「添加自定义端点」即可填入地址并自动拉取上游模型。
          </GlassCard>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            {endpoints.map((ep: any) => {
              const id = ep.id || ep.slug || ep.name;
              const epModels: string[] = Array.isArray(ep.models)
                ? ep.models.map((m: any) => (typeof m === 'string' ? m : m?.id)).filter(Boolean)
                : [];
              const defaultModel = ep.model || ep.default_model || epModels[0] || '';
              return (
                <div key={id} className="px-4 py-3.5 text-xs space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[13px] text-[var(--text-primary)]">{ep.name || id}</span>
                        {ep.is_current && <Badge tone="ok">当前使用中</Badge>}
                        {ep.api_mode && <Badge tone="neutral">{ep.api_mode}</Badge>}
                      </div>
                      <div className="font-mono-code text-[11px] text-[var(--text-muted)] truncate">
                        {ep.base_url || ep.api_url}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!ep.is_current && (
                        <Button
                          variant="secondary"
                          size="xs"
                          loading={activatingEpId === id}
                          onClick={() => void handleActivateEndpoint(id, ep.name || id)}
                        >
                          设为默认
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => openEditEndpointModal(ep)}
                        title="编辑端点或重新拉取上游模型"
                      >
                        <Pencil className="w-3 h-3" /> 编辑 / 模型
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => void handleDeleteEndpoint(id)}
                        title="删除端点"
                        className="hover:text-[var(--err)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  {(defaultModel || epModels.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {defaultModel && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-mono-code text-[var(--accent-strong)]">
                          <Sparkles className="w-2.5 h-2.5" />
                          {defaultModel}
                        </span>
                      )}
                      {epModels
                        .filter((m) => m !== defaultModel)
                        .slice(0, 4)
                        .map((m) => (
                          <span
                            key={m}
                            className="rounded-md bg-[var(--bg-surface-2)] px-2 py-0.5 text-[10.5px] font-mono-code text-[var(--text-secondary)]"
                          >
                            {m}
                          </span>
                        ))}
                      {epModels.length > 5 && (
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          +{epModels.length - 5} 个模型
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <Modal
          open={epOpen}
          onClose={() => setEpOpen(false)}
          title={epEditingId ? '编辑自定义端点与模型' : '添加自定义端点'}
          size="md"
          footer={
            <>
              <Button variant="ghost" onClick={() => setEpOpen(false)}>取消</Button>
              <Button
                variant="primary"
                loading={savingEp}
                disabled={!epName.trim() || !epUrl.trim() || (!epModel.trim() && epSelectedModels.length === 0)}
                onClick={() => void handleSaveEndpoint()}
              >
                {saveLabel}
              </Button>
            </>
          }
        >
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">端点名称</label>
                <input
                  value={epName}
                  onChange={(e) => setEpName(e.target.value)}
                  placeholder="my-relay"
                  className="w-full h-9 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">接口协议</label>
                <Select
                  value={epApiMode}
                  onChange={setEpApiMode}
                  variant="panel"
                  className="w-full"
                  options={[
                    { value: '', label: '自动检测（推荐）' },
                    { value: 'chat_completions', label: 'OpenAI Chat Completions' },
                    { value: 'codex_responses', label: 'OpenAI Responses' },
                    { value: 'anthropic_messages', label: 'Anthropic Messages' },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">Base URL</label>
              <input
                value={epUrl}
                onChange={(e) => setEpUrl(e.target.value)}
                placeholder="https://api.example.com/v1"
                className="w-full h-9 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">API Key</label>
              <div className="relative">
                <input
                  type={epShowKey ? 'text' : 'password'}
                  value={epKey}
                  onChange={(e) => setEpKey(e.target.value)}
                  placeholder={epEditingId ? '留空则保留当前已存密钥' : 'sk-...（本地无鉴权接口可留空）'}
                  className="w-full h-9 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] pl-3 pr-9 text-sm font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => setEpShowKey((v) => !v)}
                  aria-label={epShowKey ? '隐藏密钥' : '显示密钥'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {epShowKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Upstream Model Discovery Block */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]/65 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">上游模型发现与选择</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    自动请求上游 <code className="font-mono-code">/models</code> 接口并勾选需要导入的模型
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  loading={epProbing}
                  disabled={!epUrl.trim()}
                  onClick={() => void handleProbeEndpoint()}
                >
                  <RefreshCw className={cn('w-3 h-3', epProbing && 'animate-spin')} />
                  {epProbing ? '拉取中…' : '拉取上游模型'}
                </Button>
              </div>

              {epProbeStatus && (
                <div
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px]',
                    epProbeStatus.ok
                      ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                      : 'bg-[var(--warn-soft)] text-[var(--warn)]',
                  )}
                >
                  {epProbeStatus.ok && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                  <span>{epProbeStatus.message}</span>
                </div>
              )}

              {epDiscovered.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3 h-3 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        value={epModelFilter}
                        onChange={(e) => setEpModelFilter(e.target.value)}
                        placeholder={`筛选模型（已选 ${epSelectedModels.length}/${epDiscovered.length}）…`}
                        className="w-full h-7 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] pl-7 pr-2.5 text-[11.5px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEpSelectedModels(epDiscovered)}
                        className="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        全选
                      </button>
                      <button
                        type="button"
                        onClick={() => setEpSelectedModels(epModel ? [epModel] : [])}
                        className="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        仅留默认
                      </button>
                    </div>
                  </div>

                  <div className="max-h-40 overflow-y-auto flex flex-wrap gap-1.5 p-0.5">
                    {filteredDiscovered.map((id) => {
                      const picked = epSelectedModels.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggleEpModelSelection(id)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-mono-code transition-colors cursor-pointer',
                            picked
                              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-strong)] font-medium'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
                          )}
                        >
                          {picked && <Check className="w-3 h-3 shrink-0" />}
                          <span className="truncate max-w-[220px]">{id}</span>
                        </button>
                      );
                    })}
                    {filteredDiscovered.length === 0 && (
                      <div className="py-2 text-[11px] text-[var(--text-muted)]">无匹配模型</div>
                    )}
                  </div>
                </div>
              )}

              {/* Default Model Picker + Manual Entry Fallback */}
              <div className="pt-1 space-y-1.5">
                <label className="block font-medium text-[var(--text-secondary)]">默认模型</label>
                {defaultSelectOptions.length > 0 && (
                  <Select
                    value={epModel}
                    onChange={(val) => {
                      setEpModel(val);
                      if (val && !epSelectedModels.includes(val)) {
                        setEpSelectedModels((prev) => [val, ...prev]);
                      }
                    }}
                    variant="default"
                    className="w-full"
                    options={defaultSelectOptions.map((m) => ({ value: m, label: m }))}
                  />
                )}
                <input
                  value={epModel}
                  onChange={(e) => setEpModel(e.target.value)}
                  placeholder="也可直接手动输入模型 ID，如 deepseek-chat / gpt-4o"
                  className="w-full h-8 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-xs font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {/* Save Options */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={epDiscoverFlag}
                  onChange={(e) => setEpDiscoverFlag(e.target.checked)}
                  className="accent-[var(--accent)] rounded"
                />
                <span>运行时自动发现上游新模型</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={epMakeDefault}
                  onChange={(e) => setEpMakeDefault(e.target.checked)}
                  className="accent-[var(--accent)] rounded"
                />
                <span>保存后立即设为当前默认模型</span>
              </label>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // ==================== VIEW: 主模型 ====================
  return (
    <div className="space-y-7 max-w-[840px]">
      <p className="text-xs text-[var(--text-muted)]">
        应用于新会话。可在输入框的模型选择器中临时切换当前对话。
      </p>

      {isLoading && providers.length === 0 ? (
        <Skeleton className="h-44 w-full" />
      ) : (
        <div className="space-y-5">
          {/* Provider row */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <label className="text-sm font-medium text-[var(--text-primary)]">提供方</label>
            <Select
              value={selectedProvider}
              onChange={(nextProv) => {
                setSelectedProvider(nextProv);
                const firstModel = providers.find((p) => p.slug === nextProv)?.models?.[0];
                if (firstModel) setSelectedModel(firstModel);
              }}
              align="right"
              className="w-full sm:w-72"
              options={providers.map((p) => ({
                value: p.slug,
                label: p.name && p.name !== p.slug ? `${p.slug} (${p.name})` : p.slug,
              }))}
            />
          </div>

          {/* Model row */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <label className="text-sm font-medium text-[var(--text-primary)]">模型</label>
            <Select
              value={selectedModel}
              onChange={setSelectedModel}
              align="right"
              className="w-full sm:w-72"
              options={activeProviderModels.map((m) => ({ value: m, label: m }))}
            />
          </div>

          {/* Apply button right-aligned */}
          <div className="flex justify-end">
            <button
              type="button"
              disabled={applying || !selectedProvider || !selectedModel}
              onClick={() => void handleApplyMain(false)}
              className="h-8 px-4 rounded-lg bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90 active:scale-[0.98] disabled:opacity-40 transition-all cursor-pointer"
            >
              {applying ? '应用中…' : applyLabel}
            </button>
          </div>

          {/* Defaults section */}
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-5">
            <div className="text-xs font-medium text-[var(--text-muted)]">默认值</div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <label className="text-sm font-medium text-[var(--text-primary)]">推理（思考额度）</label>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  同步写入 <code className="font-mono-code">config.yaml → agent.reasoning_effort</code>
                  {isGlobal ? `（切换将同步至全部 ${targetProfiles.length} 个智能体）` : '，切换后立即生效。'}
                </p>
              </div>
              <Select
                value={reasoningEffort}
                disabled={savingReasoning}
                onChange={(val) => void handleReasoningChange(val)}
                align="right"
                className="w-full sm:w-48"
                options={REASONING_EFFORT_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div className="max-w-md space-y-1">
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  仅覆盖主聊天模型检测到的上下文窗口（以 token 计）
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  保持为 0 则使用所选模型检测到的值（当前检测：{info?.auto_context_length?.toLocaleString() ?? '—'}）。不影响辅助模型/MoA 模型。
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="number"
                  min={0}
                  value={ctxOverride}
                  onChange={(e) => setCtxOverride(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleContextSave();
                  }}
                  className="h-9 w-36 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <Button variant="secondary" size="sm" onClick={() => void handleContextSave()}>
                  {applyLabel}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
