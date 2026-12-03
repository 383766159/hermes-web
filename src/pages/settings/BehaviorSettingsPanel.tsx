import { useEffect, useState } from 'react';
import { Plus, Save, Shield, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useProfileConfig } from '@/hooks/useGatewayQueries';
import { useUiStore, type ApprovalMode } from '@/stores/uiStore';
import { formatFanoutSummary, saveConfigPatch, useSettingsTarget } from '@/lib/settingsScope';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

function ToggleRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
      <div className="min-w-0">
        <div className="text-sm font-medium text-[var(--text-primary)]">{label}</div>
        {desc && <p className="text-xs text-[var(--text-muted)] mt-0.5">{desc}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
          checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </button>
    </label>
  );
}

export function BehaviorSettingsPanel({
  view,
}: {
  view: 'chat' | 'workspace' | 'security';
}) {
  const { activeProfile, targetProfiles, saveLabel } = useSettingsTarget();
  const { data: configObj, isLoading } = useProfileConfig(activeProfile);
  const setApprovalModeLocal = useUiStore((s) => s.setApprovalMode);

  const [saving, setSaving] = useState(false);

  // ---- Chat behavior ----
  const [maxTurns, setMaxTurns] = useState('500');
  const [gatewayTimeout, setGatewayTimeout] = useState('3600');
  const [busyMode, setBusyMode] = useState('interrupt');
  const [bgNotify, setBgNotify] = useState('concise');
  const [cacheTtl, setCacheTtl] = useState('5m');
  const [guardWarn, setGuardWarn] = useState(true);
  const [guardHardStop, setGuardHardStop] = useState(false);
  const [guardNonInteractiveStop, setGuardNonInteractiveStop] = useState(true);

  // ---- Workspace & terminal ----
  const [termBackend, setTermBackend] = useState('local');
  const [termCwd, setTermCwd] = useState('.');
  const [termTimeout, setTermTimeout] = useState('180');
  const [termLifetime, setTermLifetime] = useState('300');
  const [termAutoNotify, setTermAutoNotify] = useState(true);
  const [codeTimeout, setCodeTimeout] = useState('300');
  const [codeMaxCalls, setCodeMaxCalls] = useState('50');
  const [attachStorage, setAttachStorage] = useState('hermes-home');

  // ---- Security & approvals ----
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>('smart');
  const [destructiveConfirm, setDestructiveConfirm] = useState(false);
  const [allowlist, setAllowlist] = useState<string[]>([]);
  const [newRule, setNewRule] = useState('');
  const [updateCheck, setUpdateCheck] = useState(true);
  const [preUpdateBackup, setPreUpdateBackup] = useState(false);
  const [telemetryEnabled, setTelemetryEnabled] = useState(false);

  useEffect(() => {
    if (!configObj) return;
    const agent = (configObj.agent ?? {}) as Record<string, any>;
    const display = (configObj.display ?? {}) as Record<string, any>;
    const caching = (configObj.prompt_caching ?? {}) as Record<string, any>;
    const guard = (configObj.tool_loop_guardrails ?? {}) as Record<string, any>;
    const term = (configObj.terminal ?? {}) as Record<string, any>;
    const code = (configObj.code_execution ?? {}) as Record<string, any>;
    const attach = (configObj.attachments ?? {}) as Record<string, any>;
    const approvals = (configObj.approvals ?? {}) as Record<string, any>;
    const updates = (configObj.updates ?? {}) as Record<string, any>;
    const telemetry = ((configObj.telemetry ?? {}) as Record<string, any>).shared_metrics ?? {};

    setMaxTurns(String(agent.max_turns ?? 500));
    setGatewayTimeout(String(agent.gateway_timeout ?? 3600));
    setBusyMode(String(display.busy_input_mode || 'interrupt'));
    setBgNotify(String(display.background_process_notifications || 'concise'));
    setCacheTtl(String(caching.cache_ttl || '5m'));
    setGuardWarn(guard.warnings_enabled !== false);
    setGuardHardStop(Boolean(guard.hard_stop_enabled));
    setGuardNonInteractiveStop(guard.non_interactive_hard_stop_enabled !== false);

    setTermBackend(String(term.backend || 'local'));
    setTermCwd(String(term.cwd || '.'));
    setTermTimeout(String(term.timeout ?? 180));
    setTermLifetime(String(term.lifetime_seconds ?? 300));
    setTermAutoNotify(term.process_wait_auto_notify !== false);
    setCodeTimeout(String(code.timeout ?? 300));
    setCodeMaxCalls(String(code.max_tool_calls ?? 50));
    setAttachStorage(String(attach.storage || 'hermes-home'));

    const rawMode = String(approvals.mode || 'smart');
    setApprovalMode(rawMode === 'manual' || rawMode === 'off' ? rawMode : 'smart');
    setDestructiveConfirm(Boolean(approvals.destructive_slash_confirm));
    setAllowlist(Array.isArray(configObj.command_allowlist) ? configObj.command_allowlist.map(String) : []);
    setUpdateCheck(updates.check !== false);
    setPreUpdateBackup(Boolean(updates.pre_update_backup));
    setTelemetryEnabled(Boolean(telemetry.enabled));
  }, [configObj, activeProfile]);

  const runSave = async (label: string, patch: Record<string, unknown>, after?: () => void) => {
    setSaving(true);
    try {
      const res = await saveConfigPatch(targetProfiles, patch);
      after?.();
      const summary = formatFanoutSummary(label, res);
      if (summary.ok) toast.success(summary.message);
      else toast.error(summary.message);
    } catch (err) {
      toast.error(`保存失败：${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  if (isLoading && !configObj) return <Skeleton className="h-56 w-full" />;

  // ==================== VIEW: 对话 ====================
  if (view === 'chat') {
    return (
      <div className="space-y-6 max-w-[840px]">
        <p className="text-xs text-[var(--text-muted)]">
          控制智能体对话轮次上限、网关超时、忙碌时消息处理方式、Prompt 缓存与防死循环护栏。
        </p>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">单轮最大工具调用次数 (max_turns)</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">单次回复中最多允许连续调用工具的步数。</p>
            </div>
            <input
              type="number"
              min={1}
              max={2000}
              value={maxTurns}
              onChange={(e) => setMaxTurns(e.target.value)}
              className="h-9 w-full sm:w-40 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">网关单轮超时（秒）</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                对应 <code className="font-mono-code">agent.gateway_timeout</code>，长耗时运维任务可适当调大。
              </p>
            </div>
            <input
              type="number"
              min={30}
              value={gatewayTimeout}
              onChange={(e) => setGatewayTimeout(e.target.value)}
              className="h-9 w-full sm:w-40 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">回复进行中发送新消息的行为</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                对应 <code className="font-mono-code">display.busy_input_mode</code>。
              </p>
            </div>
            <Select
              value={busyMode}
              onChange={setBusyMode}
              align="right"
              className="w-full sm:w-56"
              options={[
                { value: 'interrupt', label: '立即中断当前回复 (interrupt)' },
                { value: 'steer', label: '作为纠偏指令插入 (steer)' },
                { value: 'queue', label: '排入队列等待完成 (queue)' },
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">后台进程通知频率</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                控制长时间运行的后台命令状态推送详细度。
              </p>
            </div>
            <Select
              value={bgNotify}
              onChange={setBgNotify}
              align="right"
              className="w-full sm:w-56"
              options={[
                { value: 'off', label: '关闭 (off)' },
                { value: 'concise', label: '精简 (concise)' },
                { value: 'verbose', label: '详细 (verbose)' },
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">Prompt 缓存 TTL</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                支持 Anthropic/兼容端点的提示词缓存保活时间，有助于降低多轮成本。
              </p>
            </div>
            <Select
              value={cacheTtl}
              onChange={setCacheTtl}
              align="right"
              className="w-full sm:w-56"
              options={[
                { value: '5m', label: '5m（默认）' },
                { value: '1h', label: '1h（长对话省成本）' },
                { value: 'off', label: 'off（关闭）' },
              ]}
            />
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-1">
            <div className="text-xs font-medium text-[var(--text-muted)] mb-1">工具循环防卡死护栏</div>
            <ToggleRow
              label="重复失败时注入提醒警告"
              desc="当同一工具连续报错或无进展时提醒模型换思路。"
              checked={guardWarn}
              onChange={setGuardWarn}
            />
            <ToggleRow
              label="交互会话达到阈值强制中止"
              desc="防止模型陷入死循环消耗大量 Token（hard_stop_enabled）。"
              checked={guardHardStop}
              onChange={setGuardHardStop}
            />
            <ToggleRow
              label="定时/无人值守任务强制中止"
              desc="Cron 与后台任务发生工具死循环时自动熔断。"
              checked={guardNonInteractiveStop}
              onChange={setGuardNonInteractiveStop}
            />
          </div>

          <div className="flex justify-end pt-2">
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              onClick={() =>
                void runSave('已保存对话行为设置', {
                  agent: {
                    max_turns: Math.max(1, Number(maxTurns) || 500),
                    gateway_timeout: Math.max(30, Number(gatewayTimeout) || 3600),
                  },
                  display: {
                    busy_input_mode: busyMode,
                    background_process_notifications: bgNotify,
                  },
                  prompt_caching: { cache_ttl: cacheTtl },
                  tool_loop_guardrails: {
                    warnings_enabled: guardWarn,
                    hard_stop_enabled: guardHardStop,
                    non_interactive_hard_stop_enabled: guardNonInteractiveStop,
                  },
                })
              }
            >
              <Save className="w-3.5 h-3.5" /> {saveLabel}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== VIEW: 工作区与终端 ====================
  if (view === 'workspace') {
    return (
      <div className="space-y-6 max-w-[840px]">
        <p className="text-xs text-[var(--text-muted)]">
          配置智能体执行 Shell 命令的终端后端、默认工作目录、超时限制与脚本执行配额。
        </p>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">终端执行后端 (terminal.backend)</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">本地直接执行或隔离容器/云端沙箱执行。</p>
            </div>
            <Select
              value={termBackend}
              onChange={setTermBackend}
              align="right"
              className="w-full sm:w-56"
              options={[
                { value: 'local', label: 'local（宿主机本地）' },
                { value: 'docker', label: 'docker（容器沙箱）' },
                { value: 'ssh', label: 'ssh（远程主机）' },
                { value: 'modal', label: 'modal' },
                { value: 'daytona', label: 'daytona' },
                { value: 'vercel_sandbox', label: 'vercel_sandbox' },
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">默认工作目录 (terminal.cwd)</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">新会话启动时的默认终端路径（. 表示当前目录）。</p>
            </div>
            <input
              value={termCwd}
              onChange={(e) => setTermCwd(e.target.value)}
              placeholder="."
              className="h-9 w-full sm:w-64 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[var(--text-primary)] mb-1">单条命令超时（秒）</label>
              <input
                type="number"
                min={5}
                value={termTimeout}
                onChange={(e) => setTermTimeout(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--text-primary)] mb-1">终端空闲保活（秒）</label>
              <input
                type="number"
                min={30}
                value={termLifetime}
                onChange={(e) => setTermLifetime(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          <ToggleRow
            label="后台进程结束时自动通知智能体"
            desc="对应 terminal.process_wait_auto_notify，无需轮询即可在命令结束时唤醒继续处理。"
            checked={termAutoNotify}
            onChange={setTermAutoNotify}
          />

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-4">
            <div className="text-xs font-medium text-[var(--text-muted)]">代码沙箱与附件</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[var(--text-primary)] mb-1">
                  代码执行超时（秒）
                </label>
                <input
                  type="number"
                  min={10}
                  value={codeTimeout}
                  onChange={(e) => setCodeTimeout(e.target.value)}
                  className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--text-primary)] mb-1">
                  单次脚本最大工具调用数
                </label>
                <input
                  type="number"
                  min={1}
                  value={codeMaxCalls}
                  onChange={(e) => setCodeMaxCalls(e.target.value)}
                  className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <label className="text-sm font-medium text-[var(--text-primary)]">上传附件存储位置</label>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">对应 attachments.storage。</p>
              </div>
              <Select
                value={attachStorage}
                onChange={setAttachStorage}
                align="right"
                className="w-full sm:w-56"
                options={[
                  { value: 'hermes-home', label: 'hermes-home（档案目录）' },
                  { value: 'workspace', label: 'workspace（当前工作区）' },
                ]}
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              onClick={() =>
                void runSave('已保存工作区与终端设置', {
                  terminal: {
                    backend: termBackend,
                    cwd: termCwd.trim() || '.',
                    timeout: Math.max(5, Number(termTimeout) || 180),
                    lifetime_seconds: Math.max(30, Number(termLifetime) || 300),
                    process_wait_auto_notify: termAutoNotify,
                  },
                  code_execution: {
                    timeout: Math.max(10, Number(codeTimeout) || 300),
                    max_tool_calls: Math.max(1, Number(codeMaxCalls) || 50),
                  },
                  attachments: { storage: attachStorage },
                })
              }
            >
              <Save className="w-3.5 h-3.5" /> {saveLabel}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== VIEW: 安全与审批 ====================
  const addAllowRule = () => {
    const rule = newRule.trim();
    if (!rule) return;
    if (!allowlist.includes(rule)) setAllowlist((prev) => [...prev, rule]);
    setNewRule('');
  };

  return (
    <div className="space-y-6 max-w-[840px]">
      <p className="text-xs text-[var(--text-muted)]">
        真实写入后端 <code className="font-mono-code">config.yaml</code> 的审批模式、危险命令免审白名单与更新/遥测策略。
      </p>

      <div className="space-y-3">
        <div className="text-sm font-medium text-[var(--text-primary)]">危险命令审批模式 (approvals.mode)</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              { id: 'smart', label: '智能审批 (smart)', desc: '自动评估风险，仅高危命令弹窗询问', icon: ShieldCheck },
              { id: 'manual', label: '手动审批 (manual)', desc: '所有危险命令执行前均需手动批准', icon: Shield },
              { id: 'off', label: '免审批 YOLO (off)', desc: '直接放行所有命令，不弹出拦截提示', icon: ShieldAlert },
            ] as Array<{ id: ApprovalMode; label: string; desc: string; icon: typeof Shield }>
          ).map((m) => {
            const Icon = m.icon;
            const active = approvalMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setApprovalMode(m.id)}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Icon className="w-4 h-4 mb-1.5 text-[var(--text-primary)]" />
                <div className="text-xs font-semibold text-[var(--text-primary)]">{m.label}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{m.desc}</div>
              </button>
            );
          })}
        </div>

        <ToggleRow
          label="高危斜杠命令二次确认"
          desc="执行 /reset、/rollback 等破坏性指令前弹窗确认（approvals.destructive_slash_confirm）。"
          checked={destructiveConfirm}
          onChange={setDestructiveConfirm}
        />
      </div>

      {/* Command allowlist */}
      <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
        <div>
          <div className="text-sm font-medium text-[var(--text-primary)]">
            危险命令免审白名单 (command_allowlist)
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            命中以下模式或规则描述的命令将自动放行，不再重复要求审批（共 {allowlist.length} 条）。
          </p>
        </div>

        <div className="flex gap-2">
          <input
            value={newRule}
            onChange={(e) => setNewRule(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addAllowRule();
              }
            }}
            placeholder="输入要放行的命令规则，如 docker restart/stop..."
            className="flex-1 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-xs focus:outline-none focus:border-[var(--accent)]"
          />
          <Button variant="secondary" size="sm" onClick={addAllowRule} disabled={!newRule.trim()}>
            <Plus className="w-3.5 h-3.5" /> 添加
          </Button>
        </div>

        {allowlist.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {allowlist.map((rule) => (
              <span
                key={rule}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1 text-[11.5px] text-[var(--text-primary)]"
              >
                <span className="max-w-[340px] truncate">{rule}</span>
                <button
                  type="button"
                  onClick={() => setAllowlist((prev) => prev.filter((r) => r !== rule))}
                  className="text-[var(--text-muted)] hover:text-[var(--err)] cursor-pointer"
                  aria-label={`移除 ${rule}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">当前暂无白名单规则。</div>
        )}
      </div>

      {/* Updates & Privacy */}
      <div className="pt-4 border-t border-[var(--border-subtle)] space-y-1">
        <div className="text-xs font-medium text-[var(--text-muted)] mb-1">更新与隐私</div>
        <ToggleRow
          label="自动检查 Hermes 新版本"
          desc="启动时检测新版本可用性（updates.check）。"
          checked={updateCheck}
          onChange={setUpdateCheck}
        />
        <ToggleRow
          label="更新前自动备份数据"
          desc="执行版本升级前自动创建本地备份（updates.pre_update_backup）。"
          checked={preUpdateBackup}
          onChange={setPreUpdateBackup}
        />
        <ToggleRow
          label="匿名指标遥测"
          desc="允许匿名上报运行指标帮助改进 Hermes（telemetry.shared_metrics.enabled）。"
          checked={telemetryEnabled}
          onChange={setTelemetryEnabled}
        />
      </div>

      <div className="flex justify-end pt-2">
        <Button
          variant="primary"
          size="sm"
          loading={saving}
          onClick={() =>
            void runSave(
              '已保存安全与审批策略',
              {
                approvals: {
                  mode: approvalMode,
                  destructive_slash_confirm: destructiveConfirm,
                },
                command_allowlist: allowlist,
                updates: {
                  check: updateCheck,
                  pre_update_backup: preUpdateBackup,
                },
                telemetry: {
                  shared_metrics: {
                    enabled: telemetryEnabled,
                    send: telemetryEnabled,
                  },
                },
              },
              () => setApprovalModeLocal(approvalMode),
            )
          }
        >
          <Save className="w-3.5 h-3.5" /> {saveLabel}
        </Button>
      </div>
    </div>
  );
}
