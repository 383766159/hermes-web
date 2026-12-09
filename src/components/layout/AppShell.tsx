import { useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Inbox,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquarePlus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Pin,
  Plus,
  Search,
  Settings,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import {
  isNativeAndroid,
  registerAndroidBackHandler,
  sendNativeNotification,
  triggerNativeHaptic,
} from '@/lib/nativeBridge';
import { useLongPress } from '@/hooks/useLongPress';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore, type SidebarTab } from '@/stores/uiStore';
import { useChatStore } from '@/stores/chatStore';
import {
  fetchLatestSessionForProfile,
  pickLatestSession,
  useGatewayStatus,
  useGroupRooms,
  useInbox,
  useLatestSessionsByProfile,
  useModelInfo,
  useProfiles,
  useSessions,
} from '@/hooks/useGatewayQueries';
import { queryClient } from '@/lib/queryClient';
import { BotAvatar, RoomAvatar } from '@/components/ui/BotAvatar';
import { HermesLogo } from '@/components/ui/HermesLogo';
import { useGlide } from '@/lib/motion';
import { CommandPalette } from './CommandPalette';
import { GatewayStatusPopover } from './GatewayStatusPopover';
import { ModelSwitcherModal } from './ModelSwitcherModal';
import { SettingsModal } from '@/components/settings/SettingsModal';
import { CreateBotModal } from '@/components/settings/CreateBotModal';
import { CreateGroupModal } from '@/components/settings/CreateGroupModal';
import { SidebarContextMenus, type SidebarContextState } from './SidebarContextMenus';
import { formatRelativeTime } from '@/lib/format';
import { getProfileDisplayName } from '@/lib/profiles';
import { wsPool } from '@/lib/ws';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

const SIDEBAR_TABS: Array<{ id: SidebarTab; label: string }> = [
  { id: 'agents', label: '智能体' },
  { id: 'groups', label: '群聊' },
  { id: 'sessions', label: '会话' },
];

function useIsDesktopLg(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return matches;
}

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const isDesktop = useIsDesktopLg();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profilePreviewsReady, setProfilePreviewsReady] = useState(() => !isNativeAndroid());
  const drawerRootRef = useRef<HTMLDivElement | null>(null);
  const drawerScrimRef = useRef<HTMLDivElement | null>(null);
  const drawerPanelRef = useRef<HTMLElement | null>(null);
  const mobileMenuOpenRef = useRef(false);
  mobileMenuOpenRef.current = mobileMenuOpen;
  const [sessionSearch, setSessionSearch] = useState('');
  const [contextMenu, setContextMenu] = useState<SidebarContextState | null>(null);
  const longPress = useLongPress();

  const connection = useAuthStore((s) => s.connection);
  const logout = useAuthStore((s) => s.logout);

  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const sidebarTab = useUiStore((s) => s.sidebarTab);
  const setSidebarTab = useUiStore((s) => s.setSidebarTab);
  const leftSidebarWidth = useUiStore((s) => s.leftSidebarWidth);
  const setLeftSidebarWidth = useUiStore((s) => s.setLeftSidebarWidth);
  const leftSidebarRail = useUiStore((s) => s.leftSidebarRail);
  const setLeftSidebarRail = useUiStore((s) => s.setLeftSidebarRail);
  const toggleLeftSidebarRail = useUiStore((s) => s.toggleLeftSidebarRail);
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const openSettings = useUiStore((s) => s.openSettings);
  const createBotOpen = useUiStore((s) => s.createBotOpen);
  const setCreateBotOpen = useUiStore((s) => s.setCreateBotOpen);
  const createGroupOpen = useUiStore((s) => s.createGroupOpen);
  const setCreateGroupOpen = useUiStore((s) => s.setCreateGroupOpen);
  const desktopNotifications = useUiStore((s) => s.desktopNotifications);
  const setDesktopNotifications = useUiStore((s) => s.setDesktopNotifications);
  const rightPanelOpen = useUiStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);

  const [statusPopover, setStatusPopover] = useState<'top' | 'bottom' | 'rail' | null>(null);
  const [doneTabHint, setDoneTabHint] = useState<string | null>(null);
  const prevStreamingRef = useRef<Record<string, { profile: string; textPreview: string }>>({});
  const prevApprovalIdsRef = useRef<Set<string>>(new Set());

  const wsState = useChatStore((s) => s.wsStates[activeProfile] ?? s.wsStates.default ?? 'idle');
  const liveTurns = useChatStore((s) => s.liveTurns);
  const approvals = useChatStore((s) => s.approvals);
  const unreadProfiles = useChatStore((s) => s.unreadProfiles);
  const sidebarGlide = useGlide(sidebarTab);

  const [leftDragging, setLeftDragging] = useState(false);
  const leftDragStartRef = useRef<{ x: number; w: number; wasRail: boolean } | null>(null);

  useEffect(() => {
    if (!leftDragging) return undefined;
    const onMove = (e: PointerEvent) => {
      const start = leftDragStartRef.current;
      if (!start) return;
      const raw = start.w + (e.clientX - start.x);
      if (raw < 155) {
        if (!useUiStore.getState().leftSidebarRail) setLeftSidebarRail(true);
      } else {
        if (useUiStore.getState().leftSidebarRail) setLeftSidebarRail(false);
        setLeftSidebarWidth(raw);
      }
    };
    const onUp = () => {
      setLeftDragging(false);
      leftDragStartRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [leftDragging, setLeftSidebarRail, setLeftSidebarWidth]);

  const { data: status } = useGatewayStatus();
  const { data: modelInfo } = useModelInfo(activeProfile);
  const { data: profiles = [] } = useProfiles();
  const { data: sessions = [] } = useSessions(activeProfile, { limit: 100 });
  const { data: rooms = [] } = useGroupRooms();
  const { data: inboxData } = useInbox(activeProfile, 30);
  const inboxUnread = inboxData?.unread_count ?? 0;

  const isToolsRoute = location.pathname.startsWith('/tools');
  const isSettingsRoute = location.pathname.startsWith('/settings');
  const isInboxRoute = location.pathname.startsWith('/inbox');
  const currentChatId = location.pathname.startsWith('/chat/')
    ? decodeURIComponent(location.pathname.slice('/chat/'.length))
    : undefined;
  const currentGroupId = location.pathname.startsWith('/groups/')
    ? decodeURIComponent(location.pathname.slice('/groups/'.length))
    : undefined;

  // Defer 7-profile background preview storm on Android so WS ticket + active chat get 100% of the pipe at cold start!
  useEffect(() => {
    if (profilePreviewsReady) return;
    if (mobileMenuOpen) {
      setProfilePreviewsReady(true);
      return;
    }
    const timer = window.setTimeout(() => setProfilePreviewsReady(true), 2_200);
    return () => clearTimeout(timer);
  }, [profilePreviewsReady, mobileMenuOpen]);

  // 60fps zero-re-render finger-tracking swipe gestures for mobile sidebar (left-edge open & drag-left close)
  useEffect(() => {
    if (isDesktop) return;
    const EDGE_GRAB_PX = 34;
    let mode: 'idle' | 'pending-open' | 'pending-close' | 'dragging' = 'idle';
    let startX = 0;
    let startY = 0;
    let drawerWidth = 300;
    let progress = 0;

    const applyVisual = (p: number) => {
      const clamped = Math.max(0, Math.min(1, p));
      progress = clamped;
      const root = drawerRootRef.current;
      const scrim = drawerScrimRef.current;
      const panel = drawerPanelRef.current;
      if (!root || !scrim || !panel) return;
      root.classList.add('hb-drawer-dragging');
      root.style.visibility = 'visible';
      root.style.pointerEvents = 'auto';
      scrim.style.opacity = String(clamped);
      panel.style.transform = `translate3d(${(-100 * (1 - clamped)).toFixed(2)}%, 0, 0)`;
    };

    const clearInline = () => {
      const root = drawerRootRef.current;
      const scrim = drawerScrimRef.current;
      const panel = drawerPanelRef.current;
      if (root) {
        root.classList.remove('hb-drawer-dragging');
        root.style.visibility = '';
        root.style.pointerEvents = '';
      }
      if (scrim) scrim.style.opacity = '';
      if (panel) panel.style.transform = '';
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      drawerWidth = drawerPanelRef.current?.offsetWidth || Math.min(window.innerWidth * 0.82, 310);
      if (mobileMenuOpenRef.current) {
        mode = 'pending-close';
        progress = 1;
      } else if (startX <= EDGE_GRAB_PX) {
        mode = 'pending-open';
        progress = 0;
      } else {
        mode = 'idle';
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (mode === 'idle' || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (mode === 'pending-open') {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
          mode = 'idle';
          return;
        }
        if (dx > 10) {
          mode = 'dragging';
        } else {
          return;
        }
      } else if (mode === 'pending-close') {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
          mode = 'idle';
          return;
        }
        if (dx < -10) {
          mode = 'dragging';
        } else {
          return;
        }
      }
      if (mode === 'dragging') {
        const base = mobileMenuOpenRef.current ? 1 : 0;
        applyVisual(base + dx / Math.max(drawerWidth, 200));
      }
    };

    const onTouchEnd = () => {
      if (mode !== 'dragging') {
        mode = 'idle';
        return;
      }
      const shouldOpen = mobileMenuOpenRef.current ? progress > 0.65 : progress > 0.28;
      mode = 'idle';
      clearInline();
      setMobileMenuOpen(shouldOpen);
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      clearInline();
    };
  }, [isDesktop]);

  const profileNames = useMemo(
    () => (profilePreviewsReady ? profiles.map((p) => p.name) : []),
    [profiles, profilePreviewsReady],
  );
  const perProfileLatest = useLatestSessionsByProfile(profileNames);
  const selectSeqRef = useRef(0);

  // Map strictly newest session per profile for the "智能体" tab & background notifications
  const latestByProfile = useMemo(() => {
    const map = new Map<string, { id: string; snippet: string }>();
    perProfileLatest.forEach((s, prof) => {
      map.set(prof, { id: s.id, snippet: s.title || s.preview || '' });
    });
    const activeLatest = pickLatestSession(sessions);
    if (activeLatest) {
      map.set(activeProfile, {
        id: activeLatest.id,
        snippet: activeLatest.title || activeLatest.preview || '',
      });
    }
    return map;
  }, [perProfileLatest, sessions, activeProfile]);

  const gatewayHostLabel = useMemo(() => {
    const raw = connection?.baseUrl || '';
    try {
      return new URL(raw).host;
    } catch {
      return raw.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || 'hermes';
    }
  }, [connection?.baseUrl]);

  const handleToggleNotifications = async () => {
    if (desktopNotifications) {
      setDesktopNotifications(false);
      toast.info('已关闭后台完成提醒');
      return;
    }
    if (isNativeAndroid()) {
      setDesktopNotifications(true);
      toast.success('已开启 Android 后台通知提醒');
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast.error('当前浏览器不支持桌面通知');
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') {
      try {
        perm = await Notification.requestPermission();
      } catch {
        perm = 'denied';
      }
    }
    if (perm === 'granted') {
      setDesktopNotifications(true);
      toast.success('已开启后台任务完成桌面提醒');
    } else {
      toast.error('浏览器通知权限被拒绝，请在浏览器站点设置中允许通知');
    }
  };

  // Android native notification click deep-link -> jump straight to target session
  useEffect(() => {
    window.__hermesOpenSession = (sid: string) => {
      if (sid) navigate(`/chat/${encodeURIComponent(sid)}`);
    };
    return () => {
      delete window.__hermesOpenSession;
    };
  }, [navigate]);

  // Android system Back gesture / button: close overlays first, then pop route history
  useEffect(() => {
    return registerAndroidBackHandler(() => {
      const ui = useUiStore.getState();
      if (contextMenu) {
        setContextMenu(null);
        return true;
      }
      if (statusPopover) {
        setStatusPopover(null);
        return true;
      }
      if (ui.settingsOpen) {
        ui.closeSettings();
        return true;
      }
      if (ui.commandPaletteOpen) {
        ui.setCommandPaletteOpen(false);
        return true;
      }
      if (ui.modelPickerOpen) {
        ui.setModelPickerOpen(false);
        return true;
      }
      if (ui.createBotOpen) {
        ui.setCreateBotOpen(false);
        return true;
      }
      if (ui.createGroupOpen) {
        ui.setCreateGroupOpen(false);
        return true;
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        return true;
      }
      if (window.innerWidth < 1280 && ui.rightPanelOpen) {
        ui.setRightPanelOpen(false);
        return true;
      }
      if (
        location.pathname.startsWith('/tools') ||
        location.pathname.startsWith('/settings') ||
        location.pathname.startsWith('/inbox')
      ) {
        navigate('/chat');
        return true;
      }
      return false;
    });
  }, [contextMenu, statusPopover, mobileMenuOpen, location.pathname, navigate]);

  const handleReconnectGateway = () => {
    wsPool.closeAll();
    wsPool.getSocket(activeProfile);
    void queryClient.invalidateQueries({ queryKey: ['gateway-status'] });
    toast.info('正在重新连接 Hermes 网关…');
  };

  // Clear "done" browser tab badge once the user focuses the tab or navigates
  useEffect(() => {
    const clearHint = () => {
      if (!document.hidden) setDoneTabHint(null);
    };
    window.addEventListener('focus', clearHint);
    document.addEventListener('visibilitychange', clearHint);
    return () => {
      window.removeEventListener('focus', clearHint);
      document.removeEventListener('visibilitychange', clearHint);
    };
  }, []);

  // Background task completion + approval notifications & dynamic document.title
  useEffect(() => {
    const activeEntries = Object.entries(liveTurns).filter(([, t]) => t.status === 'streaming');
    const prev = prevStreamingRef.current;
    const nextMap: Record<string, { profile: string; textPreview: string }> = {};

    const resolveProfileName = (sid: string) => {
      for (const [prof, info] of latestByProfile.entries()) {
        if (info.id === sid) return prof;
      }
      return sid === currentChatId ? activeProfile : 'default';
    };

    for (const [sid, turn] of activeEntries) {
      nextMap[sid] = {
        profile: prev[sid]?.profile || resolveProfileName(sid),
        textPreview: (turn.text || '').replace(/\s+/g, ' ').trim().slice(0, 90),
      };
    }

    // Detect turns that just finished while hidden or in a background session
    for (const [sid, info] of Object.entries(prev)) {
      if (!nextMap[sid]) {
        const isBackground = document.hidden || sid !== currentChatId;
        if (isBackground) {
          const profObj = profiles.find((p) => p.name === info.profile);
          const botLabel = profObj ? getProfileDisplayName(profObj) : info.profile === 'default' ? 'Hermes' : info.profile;
          if (document.hidden) {
            setDoneTabHint(`✓ ${botLabel}已完成`);
          }
          if (desktopNotifications && isNativeAndroid()) {
            sendNativeNotification(
              `${botLabel} 已完成回复`,
              info.textPreview || '点击查看最新回复结果',
              sid,
            );
          } else if (
            desktopNotifications &&
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              const n = new Notification(`${botLabel} 已完成回复`, {
                body: info.textPreview || '点击查看最新回复结果',
                icon: `${import.meta.env.BASE_URL}favicon.svg?v=2`,
                tag: `hermes-done-${sid}`,
              });
              n.onclick = () => {
                window.focus();
                setActiveProfile(info.profile);
                navigate(`/chat/${encodeURIComponent(sid)}`);
                n.close();
              };
            } catch {
              // ignore browser notification errors
            }
          }
        }
      }
    }
    prevStreamingRef.current = nextMap;

    // Detect newly arrived approvals for urgent desktop notification
    const curApprovalIds = new Set(approvals.map((a) => a.request_id));
    for (const req of approvals) {
      if (!prevApprovalIdsRef.current.has(req.request_id)) {
        if (
          desktopNotifications &&
          (document.hidden || (req.session_id && req.session_id !== currentChatId)) &&
          isNativeAndroid()
        ) {
          sendNativeNotification(
            'Hermes 需要你的审批确认',
            req.command || req.description || '有待确认的危险操作请求',
            req.session_id || '',
          );
        } else if (
          desktopNotifications &&
          (document.hidden || (req.session_id && req.session_id !== currentChatId)) &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            const n = new Notification('Hermes 需要你的审批确认', {
              body: req.command || req.description || '有待确认的危险操作请求',
              icon: './favicon.svg',
              tag: `hermes-approval-${req.request_id}`,
            });
            n.onclick = () => {
              window.focus();
              if (req.session_id) navigate(`/chat/${encodeURIComponent(req.session_id)}`);
              n.close();
            };
          } catch {
            // ignore
          }
        }
      }
    }
    prevApprovalIdsRef.current = curApprovalIds;

    // Dynamic browser tab title
    if (approvals.length > 0) {
      document.title = `⚠ 待审批 (${approvals.length}) · Hermes`;
    } else if (activeEntries.length > 0) {
      const firstInfo = nextMap[activeEntries[0][0]];
      const profObj = profiles.find((p) => p.name === firstInfo?.profile);
      const botLabel = profObj ? getProfileDisplayName(profObj) : 'Hermes';
      document.title = activeEntries.length > 1
        ? `● ${activeEntries.length} 个任务运行中 · Hermes`
        : `● ${botLabel}思考中… · Hermes`;
    } else if (doneTabHint) {
      document.title = `${doneTabHint} · Hermes`;
    } else {
      const curProf = profiles.find((p) => p.name === activeProfile);
      const curLabel = curProf ? getProfileDisplayName(curProf) : 'Hermes';
      document.title = curLabel === 'Hermes' ? 'Hermes' : `${curLabel} · Hermes`;
    }
  }, [liveTurns, approvals, currentChatId, activeProfile, profiles, desktopNotifications, doneTabHint, latestByProfile, navigate, setActiveProfile]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => (s.title || s.preview || s.id).toLowerCase().includes(q));
  }, [sessions, sessionSearch]);

  const wsDotColor =
    wsState === 'open'
      ? 'bg-emerald-500'
      : wsState === 'connecting'
        ? 'bg-amber-500 animate-pulse'
        : 'bg-rose-500';

  const handleSelectAgent = async (profName: string) => {
    const seq = ++selectSeqRef.current;
    const cached = latestByProfile.get(profName);
    // Navigate first when cached so useSessionMessages doesn't fire a 1-frame stale request for oldSid + newProfile
    if (cached) {
      navigate(`/chat/${encodeURIComponent(cached.id)}`);
    }
    setActiveProfile(profName);
    void wsPool.ensureConnected(profName);
    setMobileMenuOpen(false);

    // 2) Always revalidate from server so we open the strictly newest session (e.g. created via Feishu/Cron/other tab)
    try {
      const fresh = await fetchLatestSessionForProfile(profName);
      if (seq !== selectSeqRef.current || useUiStore.getState().activeProfile !== profName) return;
      queryClient.setQueryData(['latest-session', profName], fresh);
      if (fresh) {
        if (!cached || cached.id !== fresh.id) {
          navigate(`/chat/${encodeURIComponent(fresh.id)}`, { replace: Boolean(cached) });
        }
      } else if (!cached) {
        navigate('/chat', { state: { isNew: true } });
      }
    } catch {
      if (!cached && seq === selectSeqRef.current) {
        navigate('/chat', { state: { isNew: true } });
      }
    }
  };

  const renderSidebar = (isMobile = false) => (
    <div className={cn('relative flex h-full flex-col bg-[var(--bg-sidebar)] select-none', isMobile && 'safe-area-top')}>
      {/* Top: Brand Lockup (Plan B Aero Wing Logo + Editorial Wordmark) + Compact Controls */}
      <div className="relative flex h-14 items-center justify-between px-4 shrink-0">
        <button
          type="button"
          onClick={() => {
            navigate('/chat');
            if (isMobile) setMobileMenuOpen(false);
          }}
          className="inline-flex items-center gap-2.5 cursor-pointer hover:opacity-85 transition-opacity min-w-0"
        >
          <HermesLogo size={24} className="rounded-[7px] shadow-2xs shrink-0" />
          <span className="font-serif-brand text-[20px] font-bold tracking-tight text-[var(--text-primary)] truncate">
            Hermes
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          {!isMobile && (
            <button
              type="button"
              onClick={toggleLeftSidebarRail}
              title="收起为极窄图标栏"
              aria-label="收起为极窄图标栏"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setStatusPopover((v) => (v === 'top' ? null : 'top'))}
            title={`网关 v${status?.version || '1.0.0'} · WS: ${wsState}`}
            aria-label="查看网关与连接状态"
            className="p-1 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span className={cn('block h-2.5 w-2.5 rounded-full', wsDotColor)} />
          </button>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="关闭侧栏"
              className="p-1 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <GatewayStatusPopover
          open={statusPopover === 'top'}
          onClose={() => setStatusPopover(null)}
          anchorClassName="absolute top-full left-3 mt-1"
          baseUrl={connection?.baseUrl}
          username={connection?.username}
          version={status?.version}
          wsState={wsState}
          modelName={modelInfo?.model}
          platformsConnected={status?.components?.platforms?.connected ?? 0}
          platformsConfigured={status?.components?.platforms?.configured ?? 0}
          desktopNotifications={desktopNotifications}
          persistentAuth={Boolean(connection?.persistent)}
          onToggleNotifications={() => void handleToggleNotifications()}
          onReconnect={handleReconnectGateway}
          onOpenSystem={() => {
            openSettings('system');
            if (isMobile) setMobileMenuOpen(false);
          }}
        />
      </div>

      {/* Primary Ink CTA: + 新建会话 */}
      <div className="px-3.5 pb-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            selectSeqRef.current++;
            navigate('/chat', { state: { isNew: true } });
            if (isMobile) setMobileMenuOpen(false);
          }}
          className="w-full h-10 rounded-xl bg-ink-btn flex items-center justify-center gap-2 text-[13.5px] font-medium transition-all hover:opacity-90 active:scale-[0.985] cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>新建会话</span>
        </button>
      </div>

      {/* Simple Navigation: 收件箱 + 更多 + 设置 */}
      <div className="px-2.5 pb-3 space-y-0.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            navigate('/inbox');
            if (isMobile) setMobileMenuOpen(false);
          }}
          className={cn(
            'w-full flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors cursor-pointer',
            isInboxRoute
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <span className="inline-flex items-center gap-2.5">
            <Inbox className="w-4 h-4 text-[var(--text-muted)]" />
            <span>收件箱</span>
          </span>
          {inboxUnread > 0 && (
            <span className="rounded-full bg-[var(--ok-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--ok)] tabular-nums">
              {inboxUnread > 99 ? '99+' : inboxUnread}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            navigate('/tools');
            if (isMobile) setMobileMenuOpen(false);
          }}
          className={cn(
            'w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors cursor-pointer',
            isToolsRoute
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <LayoutGrid className="w-4 h-4 text-[var(--text-muted)]" />
          <span>更多</span>
        </button>
        <button
          type="button"
          onClick={() => {
            openSettings();
            if (isMobile) setMobileMenuOpen(false);
          }}
          className={cn(
            'w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors cursor-pointer',
            settingsOpen || isSettingsRoute
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <Settings className="w-4 h-4 text-[var(--text-muted)]" />
          <span>设置</span>
        </button>
      </div>

      {/* Segmented Switcher: 智能体 | 群聊 | 会话 (Dual-spring elastic glide) */}
      <div className="px-3 pb-2.5 shrink-0">
        <div
          ref={isMobile ? undefined : sidebarGlide.box}
          role="tablist"
          aria-label="侧栏切换"
          className="hb-glide-box grid grid-cols-3 rounded-xl bg-[var(--bg-surface-2)] p-0.5"
        >
          {!isMobile && <span ref={sidebarGlide.thumb} className="hb-glide-thumb" aria-hidden="true" />}
          {SIDEBAR_TABS.map((t) => {
            const active = sidebarTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSidebarTab(t.id)}
                className={cn(
                  'relative z-10 rounded-[10px] py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                  isMobile && active && 'bg-[var(--bg-surface)] shadow-xs',
                )}
              >
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Contextual List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-2">
        {sidebarTab === 'agents' && (
          <div className="space-y-0.5">
            {profiles.map((p) => {
              const isAct = p.name === activeProfile && !isToolsRoute && !isSettingsRoute && !isInboxRoute && !currentGroupId;
              const isContextOpen = contextMenu?.target.kind === 'agent' && contextMenu.target.profile.name === p.name;
              const latest = latestByProfile.get(p.name);
              const preview = latest?.snippet || p.description || '';
              const activeLive =
                (latest?.id && liveTurns[latest.id]?.status === 'streaming' ? liveTurns[latest.id] : undefined) ??
                (isAct && currentChatId && liveTurns[currentChatId]?.status === 'streaming'
                  ? liveTurns[currentChatId]
                  : undefined);
              const botStreaming = Boolean(activeLive);
              const activeTool = activeLive?.tools
                ? [...activeLive.tools].reverse().find((t) => t.status === 'running' || t.status === 'generating')?.name
                : undefined;
              const livePhrase = botStreaming
                ? activeTool
                  ? `调用 ${activeTool}…`
                  : activeLive?.reasoning && !activeLive?.text
                    ? '思考中…'
                    : '回复中…'
                : '';
              const hasBotApproval = Boolean(
                approvals.some(
                  (a) =>
                    (latest?.id && a.session_id === latest.id) ||
                    (isAct && currentChatId && a.session_id === currentChatId),
                ),
              );
              const isUnread = Boolean(unreadProfiles[p.name]) && !isAct;
              return (
                <button
                  key={p.name}
                  type="button"
                  {...longPress.bind((pos) =>
                    setContextMenu({
                      x: pos.x,
                      y: pos.y,
                      isTouch: true,
                      target: { kind: 'agent', profile: p, latestSessionId: latest?.id },
                    }),
                  )}
                  onClick={() => {
                    if (longPress.wasJustLongPressed()) return;
                    void handleSelectAgent(p.name);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      isTouch: false,
                      target: { kind: 'agent', profile: p, latestSessionId: latest?.id },
                    });
                  }}
                  className={cn(
                    'hb-pet-target long-press-target w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 lg:py-2 text-left transition-colors cursor-pointer',
                    isAct || isContextOpen ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]',
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BotAvatar
                      name={p.name}
                      profile={p}
                      size={24}
                      live
                      state={hasBotApproval ? 'alert' : botStreaming ? 'working' : 'idle'}
                      badge={hasBotApproval ? 'alert' : botStreaming ? 'working' : null}
                    />
                    <span className={cn('text-[13.5px] truncate', isAct ? 'font-semibold text-[var(--text-primary)]' : 'font-medium text-[var(--text-primary)]')}>
                      {getProfileDisplayName(p)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {livePhrase ? (
                      <span className="max-w-[96px] truncate text-[11px] font-medium shimmer-text">
                        {livePhrase}
                      </span>
                    ) : preview ? (
                      <span className="max-w-[96px] truncate text-[11.5px] text-[var(--text-muted)]">
                        {preview}
                      </span>
                    ) : null}
                    {isUnread && (
                      <span
                        aria-label="有未读回复"
                        className="h-2 w-2 rounded-full bg-[var(--accent)] shrink-0"
                      />
                    )}
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setCreateBotOpen(true);
                if (isMobile) setMobileMenuOpen(false);
              }}
              className="mt-1.5 w-full flex items-center gap-2.5 rounded-xl border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-surface-2)] text-[var(--text-secondary)] shrink-0">
                <Plus className="w-3.5 h-3.5" />
              </span>
              <span>新建智能体</span>
            </button>
          </div>
        )}

        {sidebarTab === 'groups' && (
          <div className="space-y-0.5">
            {rooms.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">暂无群聊房间</div>
            ) : (
              rooms.map((r) => {
                const id = r.room_id || r.id || '';
                const title = r.name || r.title || id;
                const active = currentGroupId === id;
                const isContextOpen =
                  contextMenu?.target.kind === 'group' && (contextMenu.target.room.room_id || contextMenu.target.room.id) === id;
                const rawMembers = r.members ?? r.participants ?? [];
                const memberNames = Array.isArray(rawMembers)
                  ? rawMembers
                      .map((m) => (typeof m === 'string' ? m : m.profile || m.name || m.handle || ''))
                      .filter(Boolean)
                  : [];
                return (
                  <button
                    key={id}
                    type="button"
                    {...longPress.bind((pos) =>
                      setContextMenu({
                        x: pos.x,
                        y: pos.y,
                        isTouch: true,
                        target: { kind: 'group', room: r },
                      }),
                    )}
                    onClick={() => {
                      if (longPress.wasJustLongPressed()) return;
                      navigate(`/groups/${encodeURIComponent(id)}`);
                      if (isMobile) setMobileMenuOpen(false);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        isTouch: false,
                        target: { kind: 'group', room: r },
                      });
                    }}
                    className={cn(
                      'long-press-target w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 lg:py-2 text-left transition-colors cursor-pointer',
                      active || isContextOpen ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]',
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <RoomAvatar members={memberNames} fallbackName={title} size={26} />
                      <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">{title}</span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                      {formatRelativeTime(r.updated_at ?? r.created_at)}
                    </span>
                  </button>
                );
              })
            )}

            <button
              type="button"
              onClick={() => {
                setCreateGroupOpen(true);
                if (isMobile) setMobileMenuOpen(false);
              }}
              className="mt-1.5 w-full flex items-center gap-2.5 rounded-xl border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-surface-2)] text-[var(--text-secondary)] shrink-0">
                <Plus className="w-3.5 h-3.5" />
              </span>
              <span>新建群聊</span>
            </button>
          </div>
        )}

        {sidebarTab === 'sessions' && (
          <div className="space-y-1.5">
            <div className="relative px-0.5">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder="搜索会话…"
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="space-y-0.5">
              {filteredSessions.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">暂无会话</div>
              ) : (
                filteredSessions.map((s) => {
                  const active = currentChatId === s.id;
                  const isContextOpen = contextMenu?.target.kind === 'session' && contextMenu.target.session.id === s.id;
                  const title = s.title || s.preview || s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      {...longPress.bind((pos) =>
                        setContextMenu({
                          x: pos.x,
                          y: pos.y,
                          isTouch: true,
                          target: { kind: 'session', session: s },
                        }),
                      )}
                      onClick={() => {
                        if (longPress.wasJustLongPressed()) return;
                        const prof = s.profile_name || s.profile || activeProfile;
                        if (prof !== activeProfile) setActiveProfile(prof);
                        navigate(`/chat/${encodeURIComponent(s.id)}`);
                        if (isMobile) setMobileMenuOpen(false);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          isTouch: false,
                          target: { kind: 'session', session: s },
                        });
                      }}
                      className={cn(
                        'long-press-target w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 lg:py-2 text-left transition-colors cursor-pointer',
                        active || isContextOpen ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]',
                      )}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {s.pinned && <Pin className="w-3 h-3 text-[var(--accent)] shrink-0" />}
                        <span className={cn('text-[13px] truncate', active ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-primary)]')}>
                          {title}
                        </span>
                      </div>
                      <span className="text-[10.5px] text-[var(--text-muted)] shrink-0 tabular-nums">
                        {formatRelativeTime(s.updated_at ?? s.started_at)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Footer: Clean Quick Search (⌘K) + Compact Account & Live Status Bar */}
      <div className="relative border-t border-[var(--border-subtle)] px-2.5 pt-2.5 pb-[calc(0.625rem+var(--safe-bottom))] space-y-1.5 shrink-0">
        <GatewayStatusPopover
          open={statusPopover === 'bottom'}
          onClose={() => setStatusPopover(null)}
          anchorClassName="absolute bottom-full left-2.5 mb-2"
          baseUrl={connection?.baseUrl}
          username={connection?.username}
          version={status?.version}
          wsState={wsState}
          modelName={modelInfo?.model}
          platformsConnected={status?.components?.platforms?.connected ?? 0}
          platformsConfigured={status?.components?.platforms?.configured ?? 0}
          desktopNotifications={desktopNotifications}
          persistentAuth={Boolean(connection?.persistent)}
          onToggleNotifications={() => void handleToggleNotifications()}
          onReconnect={handleReconnectGateway}
          onOpenSystem={() => {
            openSettings('system');
            if (isMobile) setMobileMenuOpen(false);
          }}
        />

        <button
          type="button"
          onClick={() => {
            setCommandPaletteOpen(true);
            if (isMobile) setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>快捷搜索</span>
          </span>
          <kbd className="hidden lg:inline-block rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/80 px-1.5 py-0.5 text-[10px] font-mono-code text-[var(--text-muted)]">
            ⌘K
          </kbd>
        </button>

        <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]/70 p-1">
          <button
            type="button"
            onClick={() => setStatusPopover((v) => (v === 'bottom' ? null : 'bottom'))}
            title="查看网关连接与状态"
            className="flex flex-1 min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            <span className={cn('h-2 w-2 rounded-full shrink-0', wsDotColor)} />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium text-[var(--text-primary)] leading-tight truncate">
                {connection?.username || 'admin'}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] leading-tight truncate font-mono-code">
                {gatewayHostLabel}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={logout}
            title="退出登录"
            aria-label="退出登录"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--err-soft)] hover:text-[var(--err)] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  const renderIconRail = () => (
    <div className="flex h-full flex-col items-center bg-[var(--bg-sidebar)] py-3 select-none">
      {/* Top: Brand Mark + Expand button */}
      <div className="flex flex-col items-center gap-2 pb-2 shrink-0">
        <button
          type="button"
          onClick={toggleLeftSidebarRail}
          title="展开完整侧边栏"
          aria-label="展开完整侧边栏"
          className="group relative h-9 w-9 inline-flex items-center justify-center rounded-xl hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <HermesLogo size={24} className="rounded-[7px] group-hover:opacity-0 transition-opacity" />
          <PanelLeftOpen className="w-4 h-4 absolute opacity-0 group-hover:opacity-100 text-[var(--text-primary)] transition-opacity" />
        </button>

        <button
          type="button"
          onClick={() => {
            selectSeqRef.current++;
            navigate('/chat', { state: { isNew: true } });
          }}
          title="新建会话"
          aria-label="新建会话"
          className="h-10 w-10 rounded-xl bg-ink-btn inline-flex items-center justify-center shadow-xs hover:opacity-90 active:scale-95 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => navigate('/inbox')}
          title="收件箱"
          aria-label="收件箱"
          className={cn(
            'relative h-9 w-9 rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer',
            isInboxRoute
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <Inbox className="w-4 h-4" />
          {inboxUnread > 0 && (
            <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--ok)] ring-2 ring-[var(--bg-sidebar)]" />
          )}
        </button>
        <button
          type="button"
          onClick={() => navigate('/tools')}
          title="更多工具"
          aria-label="更多工具"
          className={cn(
            'h-9 w-9 rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer',
            isToolsRoute
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <LayoutGrid className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => openSettings()}
          title="设置"
          aria-label="设置"
          className={cn(
            'h-9 w-9 rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer',
            settingsOpen || isSettingsRoute
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      <div className="w-6 h-px bg-[var(--border-subtle)] my-1.5 shrink-0" />

      {/* Scrollable Bot & Group Avatar Rail */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none] flex flex-col items-center gap-1.5 py-1">
        {profiles.map((p) => {
          const isAct = p.name === activeProfile && !isToolsRoute && !isSettingsRoute && !isInboxRoute && !currentGroupId;
          const latest = latestByProfile.get(p.name);
          const botStreaming = Boolean(
            (latest?.id && liveTurns[latest.id]?.status === 'streaming') ||
              (isAct && currentChatId && liveTurns[currentChatId]?.status === 'streaming'),
          );
          const hasBotApproval = Boolean(
            approvals.some(
              (a) =>
                (latest?.id && a.session_id === latest.id) ||
                (isAct && currentChatId && a.session_id === currentChatId),
            ),
          );
          const isUnread = Boolean(unreadProfiles[p.name]) && !isAct;
          return (
            <button
              key={p.name}
              type="button"
              onClick={() => void handleSelectAgent(p.name)}
              title={getProfileDisplayName(p)}
              aria-label={getProfileDisplayName(p)}
              className={cn(
                'hb-pet-target relative h-11 w-11 rounded-2xl inline-flex items-center justify-center transition-colors cursor-pointer shrink-0',
                isAct ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]',
              )}
            >
              <BotAvatar
                name={p.name}
                profile={p}
                size={28}
                live
                state={hasBotApproval ? 'alert' : botStreaming ? 'working' : 'idle'}
                badge={hasBotApproval ? 'alert' : botStreaming ? 'working' : null}
              />
              {isUnread && (
                <span
                  aria-label="有未读回复"
                  className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg-sidebar)]"
                />
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setCreateBotOpen(true)}
          title="新建智能体"
          aria-label="新建智能体"
          className="h-9 w-9 rounded-xl border border-dashed border-[var(--border-subtle)] inline-flex items-center justify-center text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
        >
          <UserPlus className="w-3.5 h-3.5" />
        </button>

        <div className="w-5 h-px bg-[var(--border-subtle)] my-1 shrink-0" />
        {rooms.map((r) => {
          const id = r.room_id || r.id || '';
          const title = r.name || r.title || id;
          const active = currentGroupId === id;
          const rawM = r.members ?? r.participants ?? [];
          const mKeys = Array.isArray(rawM)
            ? rawM.map((m) => (typeof m === 'string' ? m : m.profile || m.name || m.handle || '')).filter(Boolean)
            : [];
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigate(`/groups/${encodeURIComponent(id)}`)}
              title={`群聊：${title}`}
              aria-label={`群聊：${title}`}
              className={cn(
                'h-11 w-11 rounded-2xl inline-flex items-center justify-center transition-colors cursor-pointer shrink-0',
                active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]',
              )}
            >
              <RoomAvatar members={mKeys} fallbackName={title} size={28} />
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setCreateGroupOpen(true)}
          title="新建群聊"
          aria-label="新建群聊"
          className="h-9 w-9 rounded-xl border border-dashed border-[var(--border-subtle)] inline-flex items-center justify-center text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Compact Controls */}
      <div className="relative pt-2 border-t border-[var(--border-subtle)] flex flex-col items-center gap-1 shrink-0 w-full">
        <GatewayStatusPopover
          open={statusPopover === 'rail'}
          onClose={() => setStatusPopover(null)}
          anchorClassName="absolute bottom-2 left-full ml-2"
          baseUrl={connection?.baseUrl}
          username={connection?.username}
          version={status?.version}
          wsState={wsState}
          modelName={modelInfo?.model}
          platformsConnected={status?.components?.platforms?.connected ?? 0}
          platformsConfigured={status?.components?.platforms?.configured ?? 0}
          desktopNotifications={desktopNotifications}
          persistentAuth={Boolean(connection?.persistent)}
          onToggleNotifications={() => void handleToggleNotifications()}
          onReconnect={handleReconnectGateway}
          onOpenSystem={() => openSettings('system')}
        />
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="快捷搜索 (⌘K)"
          aria-label="快捷搜索"
          className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
          className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setStatusPopover((v) => (v === 'rail' ? null : 'rail'))}
          title={`网关 v${status?.version || '1.0.0'} · WS: ${wsState}`}
          aria-label="查看网关与连接状态"
          className="relative h-9 w-9 rounded-xl inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <span className={cn('h-2.5 w-2.5 rounded-full', wsDotColor)} />
        </button>
        <button
          type="button"
          onClick={logout}
          title="退出登录"
          aria-label="退出登录"
          className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--err-soft)] hover:text-[var(--err)] transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  const activeProfileObj = profiles.find((p) => p.name === activeProfile);
  const mobileHeaderTitle = isInboxRoute
    ? '定时收件箱'
    : isToolsRoute
      ? '工作区工具'
      : isSettingsRoute
        ? '系统设置'
        : currentGroupId
          ? rooms.find((r) => (r.room_id || r.id) === currentGroupId)?.name || '多智能体群聊'
          : activeProfileObj
            ? getProfileDisplayName(activeProfileObj)
            : 'Hermes';
  const showMobileInspectorBtn = !isToolsRoute && !isSettingsRoute && !isInboxRoute;

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] safe-area-top">
      {/* Desktop Minimal Sidebar (Resizable + Auto-Snap 64px Icon Rail) */}
      {isDesktop && (
        <aside
          style={{ width: leftSidebarRail ? 64 : leftSidebarWidth }}
          className={cn(
            'relative h-full border-r border-[var(--border-subtle)] shrink-0',
            !leftDragging && 'transition-[width] duration-250 ease-out',
          )}
        >
          {leftSidebarRail ? renderIconRail() : renderSidebar(false)}

          {/* Right-edge Drag-to-Resize Grip (pull narrow < 155px to fold into Icon Rail!) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="调整左侧栏宽度"
            onPointerDown={(e) => {
              e.preventDefault();
              leftDragStartRef.current = {
                x: e.clientX,
                w: leftSidebarRail ? 64 : leftSidebarWidth,
                wasRail: leftSidebarRail,
              };
              setLeftDragging(true);
            }}
            className="group absolute -right-1 top-0 bottom-0 z-30 w-2 cursor-col-resize touch-none"
          >
            <div
              className={cn(
                'mx-auto h-full w-[2px] transition-colors',
                leftDragging ? 'bg-[var(--accent)]' : 'bg-transparent group-hover:bg-[var(--border-strong)]',
              )}
            />
          </div>
          {leftDragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}
        </aside>
      )}

      {/* Permanently-mounted GPU-composited Mobile Drawer (0 mount jank, 60fps pure translate3d!) */}
      {!isDesktop && (
        <div
          ref={drawerRootRef}
          data-open={mobileMenuOpen ? 'true' : 'false'}
          aria-hidden={!mobileMenuOpen}
          className="hb-drawer-backdrop lg:hidden"
        >
          <div
            ref={drawerScrimRef}
            onClick={() => setMobileMenuOpen(false)}
            className="hb-drawer-scrim"
          />
          <aside ref={drawerPanelRef} className="hb-drawer-panel">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area (100% pure canvas — mobile hamburger injected cleanly via context/prop) */}
      <div className="relative flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
        {/* Mobile-only top navigation bar with quick actions */}
        <div className="lg:hidden border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] shrink-0">
          <div className="flex h-12 items-center justify-between gap-2 px-2.5">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => {
                  triggerNativeHaptic('light');
                  setMobileMenuOpen(true);
                }}
                aria-label="打开菜单"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] active:scale-95 transition-transform cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" />
                <span
                  className={cn(
                    'absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--bg-canvas)]',
                    wsDotColor,
                  )}
                />
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="inline-flex items-center gap-2 min-w-0 rounded-xl px-1.5 py-1 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                {!isToolsRoute && !isSettingsRoute && !currentGroupId ? (
                  <BotAvatar name={activeProfile} profile={activeProfileObj} size={22} />
                ) : (
                  <HermesLogo size={20} className="rounded-[6px] shrink-0" />
                )}
                <div className="min-w-0 text-left">
                  <div className="truncate text-[14.5px] font-semibold leading-tight tracking-tight text-[var(--text-primary)]">
                    {mobileHeaderTitle}
                  </div>
                  {!isToolsRoute && !isSettingsRoute && !currentGroupId && currentChatId && (() => {
                    const cur = sessions.find((s) => s.id === currentChatId);
                    const rawSub = cur?.title || cur?.preview || '';
                    if (!rawSub || /^local-[0-9a-f]{16,}$/i.test(rawSub.trim())) return null;
                    return (
                      <div className="truncate text-[10.5px] leading-tight text-[var(--text-muted)] max-w-[160px]">
                        {rawSub}
                      </div>
                    );
                  })()}
                </div>
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {showMobileInspectorBtn && !currentGroupId && (
                <button
                  type="button"
                  onClick={() => {
                    triggerNativeHaptic('light');
                    selectSeqRef.current++;
                    navigate('/chat', { state: { isNew: true } });
                  }}
                  title="新建会话"
                  aria-label="新建会话"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] active:scale-95 transition-transform cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
              {showMobileInspectorBtn && (
                <button
                  type="button"
                  onClick={() => {
                    triggerNativeHaptic('light');
                    setRightPanelOpen(!rightPanelOpen);
                  }}
                  title="工作台与信息面板"
                  aria-label="工作台与信息面板"
                  className={cn(
                    'inline-flex h-9 w-9 items-center justify-center rounded-xl active:scale-95 transition-all cursor-pointer',
                    rightPanelOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                  )}
                >
                  <PanelRight className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  triggerNativeHaptic('light');
                  setCommandPaletteOpen(true);
                }}
                aria-label="全局搜索"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] active:scale-95 transition-transform cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <main className="relative flex-1 min-h-0 overflow-hidden">
          <Outlet />
        </main>
      </div>

      <CommandPalette />
      <ModelSwitcherModal />
      <SettingsModal />
      <CreateBotModal open={createBotOpen} onClose={() => setCreateBotOpen(false)} />
      <CreateGroupModal open={createGroupOpen} onClose={() => setCreateGroupOpen(false)} />
      <SidebarContextMenus
        menu={contextMenu}
        currentChatId={currentChatId}
        onCloseMenu={() => setContextMenu(null)}
        onCloseMobileSidebar={() => setMobileMenuOpen(false)}
      />
    </div>
  );
}
