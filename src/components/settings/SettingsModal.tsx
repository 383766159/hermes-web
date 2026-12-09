import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Bot,
  Brain,
  ChevronDown,
  ChevronRight,
  Compass,
  Cpu,
  GitBranch,
  Globe,
  KeyRound,
  LayoutGrid,
  Layers,
  MessageCircle,
  MessageSquare,
  Mic,
  Plug,
  Puzzle,
  Radio,
  RotateCcw,
  ScrollText,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  SunMoon,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { useUiStore, type SettingsSectionId } from '@/stores/uiStore';
import { Skeleton } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { getProfileDisplayName } from '@/lib/profiles';
import { cn } from '@/lib/cn';

const OverviewSettingsPanel = lazy(() =>
  import('@/pages/settings/OverviewSettingsPanel').then((m) => ({ default: m.OverviewSettingsPanel })),
);
const ModelsSettingsPanel = lazy(() =>
  import('@/pages/settings/ModelsSettingsPanel').then((m) => ({ default: m.ModelsSettingsPanel })),
);
const BehaviorSettingsPanel = lazy(() =>
  import('@/pages/settings/BehaviorSettingsPanel').then((m) => ({ default: m.BehaviorSettingsPanel })),
);
const ContextMediaSettingsPanel = lazy(() =>
  import('@/pages/settings/ContextMediaSettingsPanel').then((m) => ({ default: m.ContextMediaSettingsPanel })),
);
const GeneralSettingsPanel = lazy(() =>
  import('@/pages/settings/GeneralSettingsPanel').then((m) => ({ default: m.GeneralSettingsPanel })),
);
const ProfilesSettingsPanel = lazy(() =>
  import('@/pages/settings/ProfilesSettingsPanel').then((m) => ({ default: m.ProfilesSettingsPanel })),
);
const CapabilitiesSettingsPanel = lazy(() =>
  import('@/pages/settings/CapabilitiesSettingsPanel').then((m) => ({ default: m.CapabilitiesSettingsPanel })),
);
const McpSettingsPanel = lazy(() =>
  import('@/pages/settings/McpSettingsPanel').then((m) => ({ default: m.McpSettingsPanel })),
);
const ChannelsSettingsPanel = lazy(() =>
  import('@/pages/settings/ChannelsSettingsPanel').then((m) => ({ default: m.ChannelsSettingsPanel })),
);
const KeysSettingsPanel = lazy(() =>
  import('@/pages/settings/KeysSettingsPanel').then((m) => ({ default: m.KeysSettingsPanel })),
);
const SystemSettingsPanel = lazy(() =>
  import('@/pages/settings/SystemSettingsPanel').then((m) => ({ default: m.SystemSettingsPanel })),
);
const ConfigSettingsPanel = lazy(() =>
  import('@/pages/settings/ConfigSettingsPanel').then((m) => ({ default: m.ConfigSettingsPanel })),
);
const MemoryPanel = lazy(() =>
  import('@/pages/tools/MemoryPanel').then((m) => ({ default: m.MemoryPanel })),
);
const AnalyticsPanel = lazy(() =>
  import('@/pages/tools/AnalyticsPanel').then((m) => ({ default: m.AnalyticsPanel })),
);
const LogsPanel = lazy(() =>
  import('@/pages/tools/LogsPanel').then((m) => ({ default: m.LogsPanel })),
);

interface NavChild {
  id: SettingsSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  keywords?: string;
  supportsGlobal?: boolean;
}

interface NavGroup {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  children: NavChild[];
}

const SETTINGS_TREE: NavGroup[] = [
  {
    key: 'overview',
    label: '总览',
    icon: LayoutGrid,
    children: [
      { id: 'overview', label: '工作台总览', icon: LayoutGrid, keywords: 'overview dashboard team bots usage status' },
    ],
  },
  {
    key: 'model',
    label: '模型',
    icon: Cpu,
    children: [
      { id: 'model-main', label: '主模型', icon: Cpu, keywords: 'provider model reasoning context', supportsGlobal: true },
      { id: 'model-fallback', label: '备用模型', icon: RotateCcw, keywords: 'fallback backup model reset', supportsGlobal: true },
      { id: 'model-aux', label: '辅助模型', icon: Layers, keywords: 'auxiliary vision compression title approval review', supportsGlobal: true },
      { id: 'model-delegation', label: '子智能体', icon: GitBranch, keywords: 'delegation subagent max_iterations', supportsGlobal: true },
      { id: 'model-endpoints', label: '自定义端点', icon: Plug, keywords: 'custom endpoint openai base_url', supportsGlobal: true },
    ],
  },
  {
    key: 'chat-workspace',
    label: '对话与工作区',
    icon: MessageCircle,
    children: [
      { id: 'chat-behavior', label: '对话与执行', icon: MessageCircle, keywords: 'max_turns timeout busy steer queue cache guardrail', supportsGlobal: true },
      { id: 'workspace', label: '工作区与终端', icon: Terminal, keywords: 'terminal backend docker ssh cwd timeout code_execution', supportsGlobal: true },
    ],
  },
  {
    key: 'security',
    label: '安全与审批',
    icon: Shield,
    children: [
      { id: 'security', label: '审批、白名单与隐私', icon: Shield, keywords: 'approval yolo allowlist security telemetry update', supportsGlobal: true },
    ],
  },
  {
    key: 'browser',
    label: 'Browser',
    icon: Compass,
    children: [
      { id: 'browser', label: '浏览器工具', icon: Compass, keywords: 'browser playwright cdp headed timeout', supportsGlobal: true },
    ],
  },
  {
    key: 'memory',
    label: '记忆与上下文',
    icon: Brain,
    children: [
      { id: 'memory-config', label: '记忆与压缩策略', icon: Brain, keywords: 'memory compression threshold protect_last_n context', supportsGlobal: true },
      { id: 'memory', label: '持久记忆与图谱', icon: Brain, keywords: 'memory list learning graph curator' },
      { id: 'analytics', label: '用量分析', icon: BarChart3, keywords: 'usage tokens analytics cost' },
    ],
  },
  {
    key: 'voice',
    label: '语音',
    icon: Mic,
    children: [
      { id: 'voice', label: '语音识别与合成', icon: Mic, keywords: 'voice stt tts whisper language' , supportsGlobal: true },
    ],
  },
  {
    key: 'appearance',
    label: '外观与通知',
    icon: SunMoon,
    children: [
      { id: 'general', label: '主题与浏览器通知', icon: SunMoon, keywords: 'theme dark light notification' },
    ],
  },
  {
    key: 'profiles',
    label: '智能体档案',
    icon: Bot,
    children: [
      { id: 'profiles', label: 'Profile 与 SOUL.md', icon: Bot, keywords: 'agent profile soul prompt avatar' },
    ],
  },
  {
    key: 'capabilities',
    label: '能力与扩展',
    icon: Sparkles,
    children: [
      { id: 'skills', label: '技能与 Skills Hub', icon: Sparkles, keywords: 'skills hub curator lock', supportsGlobal: true },
      { id: 'plugins', label: '插件、工具集与成就', icon: Puzzle, keywords: 'plugins toolsets achievements' },
      { id: 'mcp', label: 'MCP 服务', icon: Plug, keywords: 'mcp server catalog oauth' },
    ],
  },
  {
    key: 'messaging',
    label: '消息与网关',
    icon: Radio,
    children: [
      { id: 'channels', label: '消息平台 (32)', icon: MessageSquare, keywords: 'feishu telegram discord slack whatsapp wechat' },
      { id: 'pairing', label: '设备配对与 Webhook', icon: Shield, keywords: 'pairing code approve webhook' },
    ],
  },
  {
    key: 'keys',
    label: '提供方与密钥',
    icon: KeyRound,
    children: [
      { id: 'keys', label: 'API 密钥 (.env)', icon: KeyRound, keywords: 'env secret token api key reveal', supportsGlobal: true },
    ],
  },
  {
    key: 'ops',
    label: '系统与运维',
    icon: Wrench,
    children: [
      { id: 'system', label: '网关、Doctor 与备份', icon: Wrench, keywords: 'doctor audit backup checkpoint restart update' },
      { id: 'logs', label: '实时日志', icon: ScrollText, keywords: 'logs agent gateway errors' },
    ],
  },
  {
    key: 'config',
    label: '高级配置',
    icon: SlidersHorizontal,
    children: [
      { id: 'config-structured', label: '全部配置项 (Schema)', icon: SlidersHorizontal, keywords: 'config schema edit all', supportsGlobal: true },
      { id: 'config-yaml', label: '原始 YAML', icon: SlidersHorizontal, keywords: 'yaml raw edit' },
    ],
  },
];

export function SettingsModal() {
  const open = useUiStore((s) => s.settingsOpen);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const section = useUiStore((s) => s.settingsSection);
  const setSection = useUiStore((s) => s.setSettingsSection);
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const settingsScope = useUiStore((s) => s.settingsScope);
  const setSettingsScope = useUiStore((s) => s.setSettingsScope);

  const { data: profiles = [] } = useProfiles();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ model: true });
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Ensure the group containing the active section is always expanded
  useEffect(() => {
    const grp = SETTINGS_TREE.find((g) => g.children.some((c) => c.id === section));
    if (grp) {
      setExpanded((prev) => (prev[grp.key] ? prev : { ...prev, [grp.key]: true }));
    }
  }, [section]);

  // ESC closes modal; Cmd/Ctrl+K inside modal focuses search
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeSettings();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, closeSettings]);

  const filteredTree = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return SETTINGS_TREE;
    return SETTINGS_TREE.map((g) => {
      const groupMatch = g.label.toLowerCase().includes(q);
      const children = groupMatch
        ? g.children
        : g.children.filter(
            (c) => c.label.toLowerCase().includes(q) || (c.keywords ?? '').toLowerCase().includes(q),
          );
      return { ...g, children };
    }).filter((g) => g.children.length > 0);
  }, [search]);

  const currentMeta = useMemo(() => {
    for (const g of SETTINGS_TREE) {
      for (const c of g.children) {
        if (c.id === section) return { group: g.label, item: c.label, supportsGlobal: Boolean(c.supportsGlobal) };
      }
    }
    return { group: '模型', item: '主模型', supportsGlobal: true };
  }, [section]);

  const isGlobal = settingsScope === 'all';
  const activeProfileObj = profiles.find((p) => p.name === activeProfile);
  const activeDisplayName =
    activeProfile === 'default' ? 'default' : getProfileDisplayName(activeProfileObj, activeProfile);

  const renderPanel = () => {
    switch (section) {
      case 'overview':
        return <OverviewSettingsPanel />;
      case 'model-main':
        return <ModelsSettingsPanel view="main" />;
      case 'model-fallback':
        return <ModelsSettingsPanel view="fallback" />;
      case 'model-aux':
        return <ModelsSettingsPanel view="aux" />;
      case 'model-delegation':
        return <ModelsSettingsPanel view="delegation" />;
      case 'model-endpoints':
        return <ModelsSettingsPanel view="endpoints" />;
      case 'chat-behavior':
        return <BehaviorSettingsPanel view="chat" />;
      case 'workspace':
        return <BehaviorSettingsPanel view="workspace" />;
      case 'security':
        return <BehaviorSettingsPanel view="security" />;
      case 'browser':
        return <ContextMediaSettingsPanel view="browser" />;
      case 'memory-config':
        return <ContextMediaSettingsPanel view="memory-config" />;
      case 'voice':
        return <ContextMediaSettingsPanel view="voice" />;
      case 'general':
        return <GeneralSettingsPanel />;
      case 'profiles':
        return <ProfilesSettingsPanel />;
      case 'skills':
        return <CapabilitiesSettingsPanel initialTab="skills" />;
      case 'plugins':
        return <CapabilitiesSettingsPanel initialTab="plugins" />;
      case 'mcp':
        return <McpSettingsPanel />;
      case 'channels':
        return <ChannelsSettingsPanel initialTab="platforms" />;
      case 'pairing':
        return <ChannelsSettingsPanel initialTab="pairing" />;
      case 'keys':
        return <KeysSettingsPanel />;
      case 'memory':
        return <MemoryPanel />;
      case 'analytics':
        return <AnalyticsPanel embedded />;
      case 'system':
        return <SystemSettingsPanel />;
      case 'logs':
        return (
          <div className="h-[62vh] rounded-xl border border-[var(--border-subtle)] overflow-hidden">
            <LogsPanel />
          </div>
        );
      case 'config-structured':
        return <ConfigSettingsPanel initialMode="structured" />;
      case 'config-yaml':
        return <ConfigSettingsPanel initialMode="yaml" />;
      default:
        return <ModelsSettingsPanel view="main" />;
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSettings();
          }}
          role="dialog"
          aria-modal="true"
          aria-label="设置"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[3px] p-0 md:px-6 md:pt-8 md:pb-6"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.975, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            className="relative h-[100dvh] md:h-[86vh] md:max-h-[820px] w-full md:max-w-[1180px]"
          >
            {/* Floating Centered Search Pill straddling the top border */}
            <div className="hidden md:flex absolute -top-4 left-1/2 -translate-x-1/2 z-30 items-center gap-2 h-8 w-52 focus-within:w-72 transition-all rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3.5 shadow-[var(--shadow-md)]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <input
                ref={searchInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredTree[0]?.children[0]) {
                    setSection(filteredTree[0].children[0].id);
                  }
                }}
                placeholder="搜索设置"
                className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="清除搜索"
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              ) : (
                <kbd className="rounded bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-code text-[var(--text-muted)]">
                  ⌘K
                </kbd>
              )}
            </div>

            <div className="flex h-full w-full flex-col md:flex-row overflow-hidden rounded-none md:rounded-2xl bg-[var(--bg-surface)] md:border border-[var(--border-strong)] shadow-[var(--shadow-float)]">
              {/* Mobile Top Bar with Close + Inline Search */}
              <div className="md:hidden safe-area-top border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] shrink-0">
                <div className="flex h-12 items-center justify-between gap-2 px-3">
                  <div className="flex flex-1 min-w-0 items-center gap-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2.5 h-8">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="搜索设置项…"
                      className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="清除搜索"
                        className="text-[var(--text-muted)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={closeSettings}
                    aria-label="关闭设置"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Left Accordion Tree Navigation (Horizontal Category Strip on Mobile) */}
              <aside className="flex md:flex-col w-full md:w-[232px] border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-2 md:p-2.5 overflow-x-auto md:overflow-y-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none] shrink-0 select-none">
                <div className="flex md:flex-col gap-0.5 w-full">
                  {filteredTree.map((group) => {
                    const GroupIcon = group.icon;
                    const originalGroup = SETTINGS_TREE.find((g) => g.key === group.key);
                    const isSingle = !search.trim() && (originalGroup?.children.length ?? group.children.length) === 1;
                    const isGroupActive = group.children.some((c) => c.id === section);
                    const isOpen = Boolean(search.trim()) || Boolean(expanded[group.key]);

                    if (isSingle) {
                      const child = group.children[0];
                      return (
                        <button
                          key={group.key}
                          type="button"
                          onClick={() => setSection(child.id)}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors cursor-pointer shrink-0',
                            isGroupActive
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] font-medium'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <GroupIcon className="w-4 h-4 shrink-0 opacity-75" />
                            <span className="truncate">{group.label}</span>
                          </span>
                          <ChevronRight className="hidden md:block w-3.5 h-3.5 opacity-40 shrink-0" />
                        </button>
                      );
                    }

                    return (
                      <div key={group.key} className="shrink-0 md:w-full">
                        <button
                          type="button"
                          onClick={() => {
                            setExpanded((p) => ({ ...p, [group.key]: !p[group.key] }));
                            if (!isGroupActive) setSection(group.children[0].id);
                          }}
                          className={cn(
                            'w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors cursor-pointer',
                            isGroupActive
                              ? 'bg-[var(--accent-soft)]/70 text-[var(--text-primary)] font-medium'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <GroupIcon className="w-4 h-4 shrink-0 opacity-75" />
                            <span className="truncate">{group.label}</span>
                          </span>
                          {isOpen ? (
                            <ChevronDown className="hidden md:block w-3.5 h-3.5 opacity-55 shrink-0" />
                          ) : (
                            <ChevronRight className="hidden md:block w-3.5 h-3.5 opacity-40 shrink-0" />
                          )}
                        </button>

                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.16 }}
                              className="hidden md:block overflow-hidden pl-4 pt-0.5 space-y-0.5"
                            >
                              {group.children.map((child) => {
                                const ChildIcon = child.icon;
                                const active = child.id === section;
                                return (
                                  <button
                                    key={child.id}
                                    type="button"
                                    onClick={() => setSection(child.id)}
                                    className={cn(
                                      'w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors cursor-pointer',
                                      active
                                        ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] font-medium'
                                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                                    )}
                                  >
                                    <ChildIcon className="w-3.5 h-3.5 shrink-0 opacity-75" />
                                    <span className="truncate">{child.label}</span>
                                  </button>
                                );
                              })}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </aside>

              {/* Right Main Settings Pane */}
              <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)] overflow-hidden">
                {/* Mobile Sub-Items Strip (makes all multi-child settings reachable on phones!) */}
                {(() => {
                  const activeGroup = filteredTree.find((g) => g.children.some((c) => c.id === section));
                  if (!activeGroup || activeGroup.children.length <= 1) return null;
                  return (
                    <div className="flex md:hidden items-center gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none] border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 shrink-0">
                      {activeGroup.children.map((child) => {
                        const ChildIcon = child.icon;
                        const active = child.id === section;
                        return (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => setSection(child.id)}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0 border',
                              active
                                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-strong)] font-medium'
                                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]',
                            )}
                          >
                            <ChildIcon className="w-3 h-3 shrink-0" />
                            <span>{child.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}

                {/* Top Breadcrumb & Close Button */}
                <div className="hidden md:flex h-12 items-center justify-between px-6 sm:px-8 shrink-0">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <span>设置</span>
                    <span>›</span>
                    <span>{currentMeta.group}</span>
                    <span>›</span>
                    <span className="font-medium text-[var(--text-primary)]">{currentMeta.item}</span>
                  </div>
                  <button
                    type="button"
                    onClick={closeSettings}
                    aria-label="关闭设置"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* "应用于" Global + Per-Bot Target Chips (hidden on Overview which already spans all Bots) */}
                {section !== 'overview' && (
                <div className="px-4 sm:px-8 pt-3 md:pt-0 pb-3.5 md:pb-4 border-b border-[var(--border-subtle)] shrink-0 space-y-2.5">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">应用于</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Global Apply-to-All-Bots Pill */}
                    <button
                      type="button"
                      onClick={() => setSettingsScope('all')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-all cursor-pointer border',
                        isGlobal
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-white font-medium shadow-xs'
                          : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <Globe className="w-3 h-3" />
                      <span>全部智能体 ({profiles.length || 1})</span>
                    </button>

                    <span className="h-4 w-px bg-[var(--border-subtle)] mx-0.5" aria-hidden="true" />

                    {profiles.map((p) => {
                      const active = !isGlobal && p.name === activeProfile;
                      return (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() => {
                            setSettingsScope('single');
                            setActiveProfile(p.name);
                          }}
                          className={cn(
                            'rounded-full px-3 py-1 text-xs transition-all cursor-pointer border',
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-strong)] font-medium'
                              : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {p.name === 'default' ? 'default' : getProfileDisplayName(p)}
                        </button>
                      );
                    })}
                  </div>

                  {/* Global Mode Status Strip */}
                  {isGlobal && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)]/55 px-3 py-2 text-[11.5px] text-[var(--text-primary)]">
                      <div className="flex items-center gap-2 min-w-0">
                        <Globe className="w-3.5 h-3.5 text-[var(--accent-strong)] shrink-0" />
                        <span>
                          {currentMeta.supportsGlobal
                            ? `全局批量模式：点击应用/保存将同步写入全部 ${profiles.length} 个智能体档案`
                            : '当前子页面为单档案或网关级视图，不受全局批量模式覆盖'}
                        </span>
                      </div>
                      {currentMeta.supportsGlobal && profiles.length > 1 && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] shrink-0">
                          <span>预览基准：</span>
                          <Select
                            value={activeProfile}
                            onChange={(val) => setActiveProfile(val)}
                            size="xs"
                            align="right"
                            ariaLabel="预览基准"
                            className="h-6 px-2 text-[11px] min-w-[92px]"
                            options={profiles.map((p) => ({
                              value: p.name,
                              label: p.name === 'default' ? 'default' : getProfileDisplayName(p),
                            }))}
                          />
                        </div>
                      )}
                      {!currentMeta.supportsGlobal && (
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                          当前档案：{activeDisplayName}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                )}

                {/* Scrollable Panel Content */}
                <div className="flex-1 overflow-y-auto px-4 sm:px-8 pt-5 sm:pt-6 pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-[calc(1.5rem+var(--safe-bottom))]">
                  <Suspense
                    fallback={
                      <div className="space-y-4">
                        <Skeleton className="h-8 w-44" />
                        <Skeleton className="h-44 w-full" />
                      </div>
                    }
                  >
                    {renderPanel()}
                  </Suspense>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
