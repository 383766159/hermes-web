import { NavLink, Outlet } from 'react-router-dom';
import {
  Bot,
  Cpu,
  KeyRound,
  Plug,
  Radio,
  SlidersHorizontal,
  Sparkles,
  SunMoon,
  Wrench,
} from 'lucide-react';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { useUiStore } from '@/stores/uiStore';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { cn } from '@/lib/cn';

const SETTINGS_NAV = [
  { to: '/settings/general', label: '常规与外观', icon: SunMoon },
  { to: '/settings/models', label: '模型与服务商', icon: Cpu },
  { to: '/settings/profiles', label: '智能体档案', icon: Bot },
  { to: '/settings/capabilities', label: '技能与插件', icon: Sparkles },
  { to: '/settings/mcp', label: 'MCP 服务', icon: Plug },
  { to: '/settings/channels', label: '消息与配对', icon: Radio },
  { to: '/settings/keys', label: '密钥与环境变量', icon: KeyRound },
  { to: '/settings/system', label: '系统与运维', icon: Wrench },
  { to: '/settings/config', label: '高级配置 (YAML)', icon: SlidersHorizontal },
];

export function SettingsShell() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const { data: profiles = [] } = useProfiles();

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-canvas)] overflow-hidden">
      {/* Top Profile Scope Selector */}
      <header className="flex h-12 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 shrink-0">
        <span className="text-sm font-semibold text-[var(--text-primary)] shrink-0">设置</span>
        <div className="flex items-center gap-1.5 overflow-x-auto py-1">
          <span className="text-[11px] text-[var(--text-muted)] shrink-0 hidden sm:inline">当前配置档案：</span>
          {profiles.map((p) => {
            const active = p.name === activeProfile;
            return (
              <button
                key={p.name}
                type="button"
                onClick={() => setActiveProfile(p.name)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors cursor-pointer shrink-0',
                  active
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                <BotAvatar name={p.name} size={15} />
                <span>{p.display_name || p.name}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Responsive Body: Left Settings Menu (desktop) / Horizontal Strip (mobile) */}
      <div className="flex flex-1 min-h-0 flex-col md:flex-row overflow-hidden">
        <nav className="flex md:flex-col gap-0.5 overflow-x-auto md:overflow-y-auto border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] p-2 md:w-52 shrink-0">
          {SETTINGS_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors shrink-0',
                    isActive
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                  )
                }
              >
                <Icon className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="flex-1 min-w-0 overflow-y-auto px-5 py-6 sm:px-8">
          <div className="mx-auto max-w-4xl">
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
}
