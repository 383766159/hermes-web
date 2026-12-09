import { Bell, LayoutList, MessageSquare, Moon, Palette, ShieldCheck, Smartphone, Sparkles, Sun } from 'lucide-react';
import { useUiStore, type ThemePalette, type UiScale } from '@/stores/uiStore';
import { useAuthStore } from '@/stores/authStore';
import { useGatewayStatus } from '@/hooks/useGatewayQueries';
import { isNativeAndroid } from '@/lib/nativeBridge';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { toast } from 'sonner';

const PALETTES: ReadonlyArray<{
  id: ThemePalette;
  label: string;
  desc: string;
  lightSwatch: [string, string, string];
  darkSwatch: [string, string, string];
}> = [
  { id: 'default', label: '默认清白', desc: '中性纸白与石墨深色', lightSwatch: ['#ffffff', '#f7f7f5', '#2563eb'], darkSwatch: ['#121214', '#18181b', '#60a5fa'] },
  { id: 'paper', label: '暖纸 Paper', desc: '米白暖纸与赤陶点缀', lightSwatch: ['#faf9f5', '#f3f0e8', '#d97757'], darkSwatch: ['#1f1e1b', '#262521', '#e08a6d'] },
  { id: 'mono', label: '极简 Mono', desc: '纯黑白高对比克制风', lightSwatch: ['#ffffff', '#f7f7f7', '#141414'], darkSwatch: ['#0f0f0f', '#161616', '#f4f4f5'] },
  { id: 'moonlight', label: '静谧 Moonlight', desc: '清透冷灰与深海夜蓝', lightSwatch: ['#f7f9fc', '#eef2f8', '#1e86ff'], darkSwatch: ['#0b1020', '#10172a', '#4f9dff'] },
];

export function GeneralSettingsPanel() {
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const palette = useUiStore((s) => s.palette);
  const setPalette = useUiStore((s) => s.setPalette);
  const chatLayout = useUiStore((s) => s.chatLayout);
  const setChatLayout = useUiStore((s) => s.setChatLayout);
  const uiScale = useUiStore((s) => s.uiScale);
  const setUiScale = useUiStore((s) => s.setUiScale);
  const motionLevel = useUiStore((s) => s.motionLevel);
  const setMotionLevel = useUiStore((s) => s.setMotionLevel);
  const approvalMode = useUiStore((s) => s.approvalMode);
  const desktopNotifications = useUiStore((s) => s.desktopNotifications);
  const setDesktopNotifications = useUiStore((s) => s.setDesktopNotifications);
  const connection = useAuthStore((s) => s.connection);
  const { data: status } = useGatewayStatus();
  const nativeAndroid = isNativeAndroid();

  const requestNotifications = async () => {
    if (nativeAndroid) {
      setDesktopNotifications(!desktopNotifications);
      toast.success(!desktopNotifications ? '已开启 Android 后台通知' : '已关闭 Android 后台通知');
      return;
    }
    if (!('Notification' in window)) {
      toast.error('当前浏览器不支持桌面通知');
      return;
    }
    const perm = await Notification.requestPermission();
    toast.info(perm === 'granted' ? '已开启浏览器桌面通知' : `通知权限状态：${perm}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">常规与外观</h2>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">调整主题风格、工具审批默认策略与浏览器通知</p>
      </div>

      {/* Theme & Curated Palettes */}
      <GlassCard className="space-y-4">
        <div className="space-y-2.5">
          <div className="text-sm font-semibold">明暗外观</div>
          <div className="grid grid-cols-2 gap-3 max-w-md">
            {(
              [
                { id: 'light', label: '浅色模式（推荐）', desc: '清爽高亮阅读体验', icon: Sun },
                { id: 'dark', label: '深色模式', desc: '低刺激护眼暗色', icon: Moon },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--text-primary)] bg-[var(--bg-active)]'
                      : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-1.5" />
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--text-muted)]" />
            <div className="text-sm font-semibold">主题色板</div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {PALETTES.map((p) => {
              const active = palette === p.id;
              const [cBg, cSide, cAcc] = theme === 'dark' ? p.darkSwatch : p.lightSwatch;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPalette(p.id)}
                  className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--text-primary)] bg-[var(--bg-active)]'
                      : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="mb-2 flex h-7 overflow-hidden rounded-lg border border-[var(--border-subtle)]">
                    <span className="w-1/3 h-full" style={{ background: cSide }} />
                    <span className="flex-1 h-full flex items-center justify-end pr-2" style={{ background: cBg }}>
                      <span className="h-3 w-3 rounded-full" style={{ background: cAcc }} />
                    </span>
                  </div>
                  <div className="text-xs font-semibold">{p.label}</div>
                  <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5 leading-snug">{p.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
          <div className="text-sm font-semibold">回复排版风格</div>
          <div className="grid grid-cols-2 gap-2.5 max-w-md">
            {(
              [
                { id: 'editorial', label: '平铺文档（默认）', desc: 'AI 回复直接贴合画布，适合长报告阅读', icon: LayoutList },
                { id: 'bubble', label: '柔和气泡', desc: 'AI 回复包裹在圆角浅底气泡内', icon: MessageSquare },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = chatLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChatLayout(opt.id)}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--text-primary)] bg-[var(--bg-active)]'
                      : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-1.5 text-[var(--text-muted)]" />
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5 leading-snug">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </GlassCard>

      {/* Mobile Pixel Scale (Android) */}
      {nativeAndroid && (
        <GlassCard className="space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[var(--text-muted)]" />
            <div className="text-sm font-semibold">手机端显示缩放</div>
          </div>
          <div className="grid grid-cols-3 gap-2.5 max-w-lg">
            {(
              [
                { id: 'compact', label: '紧凑', desc: '单屏显示更多内容' },
                { id: 'auto', label: '自动适配（推荐）', desc: '按屏幕 DPI 自动缩放' },
                { id: 'large', label: '舒适大字', desc: '更易读、更好点按' },
              ] as Array<{ id: UiScale; label: string; desc: string }>
            ).map((opt) => {
              const active = uiScale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setUiScale(opt.id)}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--text-primary)] bg-[var(--bg-active)]'
                      : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </GlassCard>
      )}

      {/* Motion Level */}
      <GlassCard className="space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[var(--text-muted)]" />
          <div className="text-sm font-semibold">头像与微动效</div>
        </div>
        <div className="grid grid-cols-3 gap-2.5 max-w-lg">
          {(
            [
              { id: 'quiet', label: '精简', desc: '仅保留基础状态反馈' },
              { id: 'normal', label: '标准', desc: '眼神跟随、悬停互动与弹簧' },
              { id: 'lively', label: '灵动（推荐）', desc: '增加空闲轻眨眼与活泼彩蛋' },
            ] as const
          ).map((opt) => {
            const active = motionLevel === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMotionLevel(opt.id)}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--text-primary)] bg-[var(--bg-active)]'
                    : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* Quick Link to Backend Security & Approval */}
      <GlassCard className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold">审批模式与命令白名单</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            当前本地快捷状态：{approvalMode === 'smart' ? '智能审批' : approvalMode === 'manual' ? '手动审批' : '免审批'} · 如需修改并同步写入后端 config.yaml（支持一键应用到全部智能体），请前往「安全与审批」。
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => useUiStore.getState().setSettingsSection('security')}>
          <ShieldCheck className="w-3.5 h-3.5" /> 前往安全与审批
        </Button>
      </GlassCard>

      {/* Notifications & Gateway */}
      <GlassCard className="space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold">浏览器后台通知</div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">页面切到后台时，智能体回复或请求审批发送系统提醒</div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void requestNotifications()}>
            <Bell className="w-3.5 h-3.5" /> 授权通知
          </Button>
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">已连接网关</span>
            <span className="font-mono-code">{connection?.baseUrl}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">网关版本</span>
            <Badge tone="ok">v{status?.version || '0.23.4'}</Badge>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">快捷命令面板</span>
            <kbd className="rounded bg-[var(--bg-surface-2)] px-1.5 py-0.5 font-mono-code">⌘K / Ctrl+K</kbd>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
