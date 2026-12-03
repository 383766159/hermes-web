import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useProfileConfig } from '@/hooks/useGatewayQueries';
import { apiGet, withProfile } from '@/lib/api';
import { formatFanoutSummary, saveConfigPatch, useSettingsTarget } from '@/lib/settingsScope';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

function SwitchRow({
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

export function ContextMediaSettingsPanel({
  view,
}: {
  view: 'memory-config' | 'browser' | 'voice';
}) {
  const { activeProfile, targetProfiles, saveLabel } = useSettingsTarget();
  const { data: configObj, isLoading } = useProfileConfig(activeProfile);
  const { data: schemaData } = useQuery({
    queryKey: ['config-schema', activeProfile],
    queryFn: () =>
      apiGet<{ fields?: Record<string, { type?: string; options?: string[]; description?: string }> }>(
        withProfile('/api/config/schema', activeProfile),
      ),
    staleTime: 120_000,
  });

  const [saving, setSaving] = useState(false);

  // ---- Memory & Compression ----
  const [memEnabled, setMemEnabled] = useState(true);
  const [userProfileEnabled, setUserProfileEnabled] = useState(true);
  const [memCharLimit, setMemCharLimit] = useState('2200');
  const [userCharLimit, setUserCharLimit] = useState('1375');
  const [nudgeInterval, setNudgeInterval] = useState('10');
  const [memProvider, setMemProvider] = useState('');

  const [compEnabled, setCompEnabled] = useState(true);
  const [compThreshold, setCompThreshold] = useState('0.5');
  const [compTargetRatio, setCompTargetRatio] = useState('0.2');
  const [compProtectLast, setCompProtectLast] = useState('20');
  const [compProtectFirst, setCompProtectFirst] = useState('3');
  const [compIdleSec, setCompIdleSec] = useState('0');
  const [compProgressNotices, setCompProgressNotices] = useState(false);

  // ---- Browser ----
  const [browserTimeout, setBrowserTimeout] = useState('120');
  const [browserHeaded, setBrowserHeaded] = useState(false);
  const [browserBackend, setBrowserBackend] = useState('');

  // ---- Voice / STT / TTS ----
  const [sttEnabled, setSttEnabled] = useState(true);
  const [sttProvider, setSttProvider] = useState('local');
  const [sttLang, setSttLang] = useState('zh');
  const [sttLocalModel, setSttLocalModel] = useState('base');
  const [sttOpenaiModel, setSttOpenaiModel] = useState('whisper-1');
  const [voiceChatMode, setVoiceChatMode] = useState('chained');
  const [ttsProvider, setTtsProvider] = useState('');

  useEffect(() => {
    if (!configObj) return;
    const mem = (configObj.memory ?? {}) as Record<string, any>;
    const comp = (configObj.compression ?? {}) as Record<string, any>;
    const br = (configObj.browser ?? {}) as Record<string, any>;
    const stt = (configObj.stt ?? {}) as Record<string, any>;
    const voice = (configObj.voice ?? {}) as Record<string, any>;
    const tts = (configObj.tts ?? {}) as Record<string, any>;

    setMemEnabled(mem.memory_enabled !== false);
    setUserProfileEnabled(mem.user_profile_enabled !== false);
    setMemCharLimit(String(mem.memory_char_limit ?? 2200));
    setUserCharLimit(String(mem.user_char_limit ?? 1375));
    setNudgeInterval(String(mem.nudge_interval ?? 10));
    setMemProvider(String(mem.provider ?? ''));

    setCompEnabled(comp.enabled !== false);
    setCompThreshold(String(comp.threshold ?? 0.5));
    setCompTargetRatio(String(comp.target_ratio ?? 0.2));
    setCompProtectLast(String(comp.protect_last_n ?? 20));
    setCompProtectFirst(String(comp.protect_first_n ?? 3));
    setCompIdleSec(String(comp.idle_compact_after_seconds ?? 0));
    setCompProgressNotices(Boolean(comp.progress_notices));

    setBrowserTimeout(String(br.inactivity_timeout ?? 120));
    setBrowserHeaded(Boolean(br.headed));
    setBrowserBackend(String(br.backend ?? ''));

    setSttEnabled(stt.enabled !== false);
    setSttProvider(String(stt.provider ?? 'local'));
    setSttLang(String(stt.language ?? 'zh'));
    setSttLocalModel(String(stt.local?.model ?? 'base'));
    setSttOpenaiModel(String(stt.openai?.model ?? 'whisper-1'));
    setVoiceChatMode(String(voice.voice_chat_mode ?? 'chained'));
    setTtsProvider(String(tts.provider ?? ''));
  }, [configObj, activeProfile]);

  const runSave = async (label: string, patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      const res = await saveConfigPatch(targetProfiles, patch);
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

  const memProviderOptions = schemaData?.fields?.['memory.provider']?.options ?? [''];
  const browserBackendOptions = schemaData?.fields?.['browser.backend']?.options ?? [];
  const voiceModeOptions = schemaData?.fields?.['voice.voice_chat_mode']?.options ?? ['chained', 'realtime'];
  const ttsProviderOptions = schemaData?.fields?.['tts.provider']?.options ?? ['edge', 'openai', 'elevenlabs', 'neutts'];

  // ==================== VIEW: 记忆与上下文压缩 ====================
  if (view === 'memory-config') {
    return (
      <div className="space-y-6 max-w-[840px]">
        <p className="text-xs text-[var(--text-muted)]">
          管理持久记忆写入策略与长对话自动上下文压缩参数，避免超长会话撑爆上下文或丢掉关键历史。
        </p>

        {/* Memory Section */}
        <div className="space-y-3">
          <div className="text-xs font-medium text-[var(--text-muted)]">持久记忆 (memory)</div>
          <SwitchRow
            label="启用长期记忆 (MEMORY.md)"
            desc="允许智能体跨会话记住关键项目事实、决策和偏好。"
            checked={memEnabled}
            onChange={setMemEnabled}
          />
          <SwitchRow
            label="启用用户画像 (USER.md)"
            desc="允许智能体维护对你的习惯与协作偏好总结。"
            checked={userProfileEnabled}
            onChange={setUserProfileEnabled}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                记忆字数上限
              </label>
              <input
                type="number"
                min={200}
                value={memCharLimit}
                onChange={(e) => setMemCharLimit(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                用户画像字数上限
              </label>
              <input
                type="number"
                min={200}
                value={userCharLimit}
                onChange={(e) => setUserCharLimit(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                整理提醒间隔（轮）
              </label>
              <input
                type="number"
                min={0}
                value={nudgeInterval}
                onChange={(e) => setNudgeInterval(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">外部记忆插件提供方</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">留空使用内置 Markdown 记忆。</p>
            </div>
            <Select
              value={memProvider}
              onChange={setMemProvider}
              align="right"
              className="w-full sm:w-52"
              options={memProviderOptions.map((opt) => ({
                value: opt,
                label: opt || '内置记忆（默认）',
              }))}
            />
          </div>
        </div>

        {/* Compression Section */}
        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <div className="text-xs font-medium text-[var(--text-muted)]">上下文自动压缩 (compression)</div>
          <SwitchRow
            label="启用上下文自动压缩"
            desc="对话接近阈值时自动将旧历史提炼为摘要，保持响应速度与准确度。"
            checked={compEnabled}
            onChange={setCompEnabled}
          />
          <SwitchRow
            label="压缩时显示进度提示"
            desc="对应 compression.progress_notices。"
            checked={compProgressNotices}
            onChange={setCompProgressNotices}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                触发阈值 (0.1–0.95)
              </label>
              <input
                type="number"
                step="0.05"
                min={0.1}
                max={0.95}
                value={compThreshold}
                onChange={(e) => setCompThreshold(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                压缩目标占比 (0.05–0.8)
              </label>
              <input
                type="number"
                step="0.05"
                min={0.05}
                max={0.8}
                value={compTargetRatio}
                onChange={(e) => setCompTargetRatio(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                空闲自动压缩（秒，0 禁用）
              </label>
              <input
                type="number"
                min={0}
                value={compIdleSec}
                onChange={(e) => setCompIdleSec(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                保护最近消息条数 (protect_last_n)
              </label>
              <input
                type="number"
                min={1}
                value={compProtectLast}
                onChange={(e) => setCompProtectLast(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                保护开头消息条数 (protect_first_n)
              </label>
              <input
                type="number"
                min={0}
                value={compProtectFirst}
                onChange={(e) => setCompProtectFirst(e.target.value)}
                className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button
            variant="primary"
            size="sm"
            loading={saving}
            onClick={() =>
              void runSave('已保存记忆与上下文压缩设置', {
                memory: {
                  memory_enabled: memEnabled,
                  user_profile_enabled: userProfileEnabled,
                  memory_char_limit: Math.max(200, Number(memCharLimit) || 2200),
                  user_char_limit: Math.max(200, Number(userCharLimit) || 1375),
                  nudge_interval: Math.max(0, Number(nudgeInterval) || 10),
                  provider: memProvider,
                },
                compression: {
                  enabled: compEnabled,
                  progress_notices: compProgressNotices,
                  threshold: Math.min(0.95, Math.max(0.1, Number(compThreshold) || 0.5)),
                  target_ratio: Math.min(0.8, Math.max(0.05, Number(compTargetRatio) || 0.2)),
                  protect_last_n: Math.max(1, Number(compProtectLast) || 20),
                  protect_first_n: Math.max(0, Number(compProtectFirst) || 3),
                  idle_compact_after_seconds: Math.max(0, Number(compIdleSec) || 0),
                },
              })
            }
          >
            <Save className="w-3.5 h-3.5" /> {saveLabel}
          </Button>
        </div>
      </div>
    );
  }

  // ==================== VIEW: Browser ====================
  if (view === 'browser') {
    return (
      <div className="space-y-6 max-w-[840px]">
        <p className="text-xs text-[var(--text-muted)]">
          配置智能体内置浏览器工具（Playwright / CDP）的窗口行为与空闲回收超时。
        </p>

        <div className="space-y-4">
          {browserBackendOptions.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <label className="text-sm font-medium text-[var(--text-primary)]">浏览器后端 (browser.backend)</label>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">选择内置本地浏览器或云端浏览器服务。</p>
              </div>
              <Select
                value={browserBackend}
                onChange={setBrowserBackend}
                align="right"
                className="w-full sm:w-52"
                options={[
                  { value: '', label: '默认自动' },
                  ...browserBackendOptions.map((opt) => ({ value: opt, label: opt })),
                ]}
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <label className="text-sm font-medium text-[var(--text-primary)]">空闲自动关闭超时（秒）</label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                对应 <code className="font-mono-code">browser.inactivity_timeout</code>，空闲超时后自动回收浏览器进程释放内存。
              </p>
            </div>
            <input
              type="number"
              min={15}
              value={browserTimeout}
              onChange={(e) => setBrowserTimeout(e.target.value)}
              className="h-9 w-full sm:w-40 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm tabular-nums"
            />
          </div>

          <SwitchRow
            label="可视化窗口模式 (browser.headed)"
            desc="开启后以非无头模式运行浏览器并在轮次间保留窗口（仅带桌面环境的主机适用）。"
            checked={browserHeaded}
            onChange={setBrowserHeaded}
          />

          <div className="flex justify-end pt-2">
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              onClick={() =>
                void runSave('已保存 Browser 设置', {
                  browser: {
                    inactivity_timeout: Math.max(15, Number(browserTimeout) || 120),
                    headed: browserHeaded,
                    ...(browserBackend ? { backend: browserBackend } : {}),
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

  // ==================== VIEW: 语音 (STT / TTS / Voice) ====================
  return (
    <div className="space-y-6 max-w-[840px]">
      <p className="text-xs text-[var(--text-muted)]">
        配置语音转文字（STT）、语音合成（TTS）与语音对话链路模式。
      </p>

      <div className="space-y-4">
        <SwitchRow
          label="启用语音转文字 (stt.enabled)"
          desc="允许在对话与消息平台中自动转写发送的语音消息。"
          checked={sttEnabled}
          onChange={setSttEnabled}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              默认识别语言 (stt.language)
            </label>
            <input
              value={sttLang}
              onChange={(e) => setSttLang(e.target.value)}
              placeholder="zh / en"
              className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              本地 Whisper 模型 (stt.local.model)
            </label>
            <Select
              value={sttLocalModel}
              onChange={setSttLocalModel}
              className="w-full"
              options={['tiny', 'base', 'small', 'medium', 'large-v3'].map((m) => ({ value: m, label: m }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              OpenAI 转写模型 (stt.openai.model)
            </label>
            <input
              value={sttOpenaiModel}
              onChange={(e) => setSttOpenaiModel(e.target.value)}
              placeholder="whisper-1"
              className="h-9 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              语音对话模式 (voice.voice_chat_mode)
            </label>
            <Select
              value={voiceChatMode}
              onChange={setVoiceChatMode}
              className="w-full"
              options={voiceModeOptions.map((m) => ({ value: m, label: m }))}
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
          <div>
            <label className="text-sm font-medium text-[var(--text-primary)]">语音合成提供方 (tts.provider)</label>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">用于智能体语音播报的 TTS 引擎。</p>
          </div>
          <Select
            value={ttsProvider}
            onChange={setTtsProvider}
            align="right"
            className="w-full sm:w-52"
            options={[
              { value: '', label: '默认 / 未指定' },
              ...ttsProviderOptions.map((opt) => ({ value: opt, label: opt })),
            ]}
          />
        </div>

        <div className="flex justify-end pt-2">
          <Button
            variant="primary"
            size="sm"
            loading={saving}
            onClick={() =>
              void runSave('已保存语音与转写设置', {
                stt: {
                  enabled: sttEnabled,
                  ...(sttProvider ? { provider: sttProvider } : {}),
                  language: sttLang.trim() || 'zh',
                  local: { model: sttLocalModel },
                  openai: { model: sttOpenaiModel.trim() || 'whisper-1' },
                },
                voice: { voice_chat_mode: voiceChatMode },
                ...(ttsProvider ? { tts: { provider: ttsProvider } } : {}),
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
