import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bot,
  Brain,
  Clock,
  Cpu,
  FolderOpen,
  Inbox,
  Kanban,
  KeyRound,
  MessageSquare,
  MessageSquarePlus,
  MessagesSquare,
  Moon,
  Plug,
  Radio,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { useUiStore } from '@/stores/uiStore';
import { useProfiles, useSessions } from '@/hooks/useGatewayQueries';
import { getProfileDisplayName } from '@/lib/profiles';

interface CmdItem {
  id: string;
  group: string;
  label: string;
  sub?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette() {
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const theme = useUiStore((s) => s.theme);
  const setModelPickerOpen = useUiStore((s) => s.setModelPickerOpen);
  const openSettings = useUiStore((s) => s.openSettings);
  const setCreateBotOpen = useUiStore((s) => s.setCreateBotOpen);
  const setCreateGroupOpen = useUiStore((s) => s.setCreateGroupOpen);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const activeProfile = useUiStore((s) => s.activeProfile);

  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  const { data: sessions = [] } = useSessions(activeProfile, { limit: 60 });
  const { data: profiles = [] } = useProfiles();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useUiStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelected(0);
    }
  }, [open]);

  const items = useMemo<CmdItem[]>(() => {
    const go = (to: string) => () => {
      navigate(to);
      setOpen(false);
    };

    const nav: CmdItem[] = [
      {
        id: 'act-new',
        group: '快捷动作',
        label: '新建对话',
        sub: '开启新会话',
        icon: <MessageSquarePlus className="w-4 h-4" />,
        run: () => {
          navigate('/chat', { state: { isNew: true } });
          setOpen(false);
        },
      },
      {
        id: 'act-new-bot',
        group: '快捷动作',
        label: '新建智能体',
        sub: '创建独立工作区、人设与外观的机器人',
        icon: <UserPlus className="w-4 h-4" />,
        run: () => {
          setOpen(false);
          setCreateBotOpen(true);
        },
      },
      {
        id: 'act-new-group',
        group: '快捷动作',
        label: '新建群聊',
        sub: '拉入 2–6 位智能体组建多智能体讨论群',
        icon: <MessagesSquare className="w-4 h-4" />,
        run: () => {
          setOpen(false);
          setCreateGroupOpen(true);
        },
      },
      { id: 'act-model', group: '快捷动作', label: '切换主模型', sub: '打开全局模型选择器', icon: <Cpu className="w-4 h-4" />, run: () => { setOpen(false); setModelPickerOpen(true); } },
      {
        id: 'act-theme',
        group: '快捷动作',
        label: theme === 'dark' ? '切换浅白主题' : '切换石墨深色主题',
        icon: theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />,
        run: () => { toggleTheme(); setOpen(false); },
      },
      { id: 't-inbox', group: '更多工具', label: '定时收件箱 (Inbox)', sub: '查看 Hermes 1.0.0 定时任务结果与未读提醒', icon: <Inbox className="w-4 h-4" />, run: go('/inbox') },
      { id: 't-kanban', group: '更多工具', label: '任务看板 (Kanban)', sub: '多智能体拖拽看板', icon: <Kanban className="w-4 h-4" />, run: go('/tools/kanban') },
      { id: 't-files', group: '更多工具', label: '文件与 Git 工作区', sub: '在线编辑文件与查看 Diff', icon: <FolderOpen className="w-4 h-4" />, run: go('/tools/files') },
      { id: 't-cron', group: '更多工具', label: '定时任务与蓝图', sub: '16 套官方自动化蓝图', icon: <Clock className="w-4 h-4" />, run: go('/tools/cron') },
      { id: 't-analytics', group: '更多工具', label: '用量分析', sub: 'Token 与模型分布图表', icon: <BarChart3 className="w-4 h-4" />, run: go('/tools/analytics') },
      { id: 't-memory', group: '更多工具', label: '记忆与学习图谱', sub: '持久记忆、Curator 与知识节点', icon: <Brain className="w-4 h-4" />, run: go('/tools/memory') },
      { id: 't-logs', group: '更多工具', label: '实时日志', sub: '8 类网关与执行日志', icon: <ScrollText className="w-4 h-4" />, run: go('/tools/logs') },
      { id: 't-sessions', group: '更多工具', label: '会话管理', sub: '置顶、批量清理与导出', icon: <Activity className="w-4 h-4" />, run: go('/tools/sessions') },
      { id: 't-groups', group: '更多工具', label: '多智能体群聊', icon: <MessagesSquare className="w-4 h-4" />, run: go('/groups') },
      { id: 's-models', group: '设置与配置', label: '模型与服务商', icon: <Cpu className="w-4 h-4" />, run: () => { setOpen(false); openSettings('model-main'); } },
      { id: 's-profiles', group: '设置与配置', label: '智能体档案与 SOUL.md', icon: <Bot className="w-4 h-4" />, run: () => { setOpen(false); openSettings('profiles'); } },
      { id: 's-caps', group: '设置与配置', label: '技能、插件与工具集', icon: <Sparkles className="w-4 h-4" />, run: () => { setOpen(false); openSettings('skills'); } },
      { id: 's-mcp', group: '设置与配置', label: 'MCP 服务管理', icon: <Plug className="w-4 h-4" />, run: () => { setOpen(false); openSettings('mcp'); } },
      { id: 's-channels', group: '设置与配置', label: '消息平台与设备配对', icon: <Radio className="w-4 h-4" />, run: () => { setOpen(false); openSettings('channels'); } },
      { id: 's-keys', group: '设置与配置', label: '密钥与环境变量 (.env)', icon: <KeyRound className="w-4 h-4" />, run: () => { setOpen(false); openSettings('keys'); } },
      { id: 's-system', group: '设置与配置', label: '系统运维与 Doctor 体检', icon: <Wrench className="w-4 h-4" />, run: () => { setOpen(false); openSettings('system'); } },
      { id: 's-config', group: '设置与配置', label: '高级配置 (config.yaml)', icon: <Settings className="w-4 h-4" />, run: () => { setOpen(false); openSettings('config-structured'); } },
    ];

    const profItems: CmdItem[] = profiles.map((p) => ({
      id: `prof-${p.name}`,
      group: '切换智能体档案',
      label: getProfileDisplayName(p),
      sub: `@${p.name}`,
      icon: <Bot className="w-4 h-4" />,
      run: () => {
        setActiveProfile(p.name);
        navigate('/chat');
        setOpen(false);
      },
    }));

    const sessItems: CmdItem[] = sessions.map((s) => ({
      id: `sess-${s.id}`,
      group: '最近会话',
      label: s.title || s.preview || s.id,
      sub: [
        s.preview && s.preview !== s.title ? s.preview.slice(0, 60) : null,
        `${s.message_count ?? 0} 条消息`,
        s.model ? s.model.split('/').pop() : null,
      ]
        .filter(Boolean)
        .join(' · '),
      icon: <MessageSquare className="w-4 h-4" />,
      run: () => {
        const prof = s.profile_name || s.profile || activeProfile;
        if (prof !== activeProfile) setActiveProfile(prof);
        navigate(`/chat/${encodeURIComponent(s.id)}`);
        setOpen(false);
      },
    }));

    const all = [...nav, ...profItems, ...sessItems];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 24);
    return all.filter((i) => i.label.toLowerCase().includes(q) || (i.sub ?? '').toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
  }, [navigate, setOpen, setModelPickerOpen, openSettings, setCreateBotOpen, setCreateGroupOpen, theme, toggleTheme, profiles, sessions, query, setActiveProfile, activeProfile]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelected((s) => (items.length ? (s + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelected((s) => (items.length ? (s - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' && items[selected]) {
        e.preventDefault();
        items[selected].run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items, selected, setOpen]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="全局命令面板"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 backdrop-blur-[2px] pt-[12vh] px-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-[var(--shadow-float)]"
          >
            <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
              <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索会话、设置、工具或快捷命令…"
                autoFocus
                className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <kbd className="rounded bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-code text-[var(--text-muted)]">ESC</kbd>
            </div>

            <div className="max-h-[54vh] overflow-y-auto p-2">
              {items.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-muted)]">没有找到匹配项</div>
              ) : (
                items.map((item, idx) => {
                  const showHeader = idx === 0 || item.group !== items[idx - 1].group;
                  const active = idx === selected;
                  return (
                    <React.Fragment key={item.id}>
                      {showHeader && (
                        <div className="px-2.5 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        onMouseEnter={() => setSelected(idx)}
                        onClick={item.run}
                        className={`w-full flex items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                          active ? 'bg-[var(--bg-active)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="text-[var(--text-muted)]">{item.icon}</span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">{item.label}</div>
                          {item.sub && <div className="text-[11px] text-[var(--text-muted)] truncate">{item.sub}</div>}
                        </div>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
