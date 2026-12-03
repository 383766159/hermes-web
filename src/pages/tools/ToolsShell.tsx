import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { Activity, ArrowLeft, BarChart3, Brain, Clock, FolderOpen, Kanban, ScrollText } from 'lucide-react';
import { useUiStore } from '@/stores/uiStore';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { getProfileDisplayName } from '@/lib/profiles';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { cn } from '@/lib/cn';

const TOOL_TABS = [
  { to: '/tools/kanban', label: '任务看板', icon: Kanban },
  { to: '/tools/files', label: '文件与 Git', icon: FolderOpen },
  { to: '/tools/cron', label: '定时任务', icon: Clock },
  { to: '/tools/analytics', label: '用量分析', icon: BarChart3 },
  { to: '/tools/memory', label: '记忆图谱', icon: Brain },
  { to: '/tools/logs', label: '实时日志', icon: ScrollText },
  { to: '/tools/sessions', label: '会话管理', icon: Activity },
];

export function ToolsShell() {
  const navigate = useNavigate();
  const activeProfile = useUiStore((s) => s.activeProfile);
  const { data: profiles = [] } = useProfiles();
  const curProfile = profiles.find((p) => p.name === activeProfile);
  const botName = curProfile ? getProfileDisplayName(curProfile) : activeProfile === 'default' ? 'Hermes' : activeProfile;

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-canvas)] overflow-hidden">
      <header className="flex h-12 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
          {TOOL_TABS.map((t) => {
            const Icon = t.icon;
            return (
              <NavLink
                key={t.to}
                to={t.to}
                className={({ isActive }) =>
                  cn(
                    'relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0',
                    isActive ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="tools-tab-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-lg bg-[var(--bg-active)]"
                      />
                    )}
                    <Icon className="relative z-10 w-3.5 h-3.5" />
                    <span className="relative z-10">{t.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            title={`当前工作区所属智能体：${botName}`}
            className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel)] pl-1.5 pr-2.5 py-1 text-[11px] text-[var(--text-secondary)]"
          >
            <BotAvatar name={activeProfile} profile={curProfile} size={18} />
            <span className="max-w-[96px] truncate font-medium text-[var(--text-primary)]">{botName}</span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/chat')}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">返回对话</span>
          </button>
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-hidden">
        <Outlet />
      </div>
    </div>
  );
}
