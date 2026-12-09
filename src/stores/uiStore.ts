import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MotionLevel } from '@/lib/motion';
import { isNativeAndroid, syncNativeSystemBars } from '@/lib/nativeBridge';

export type ThemeMode = 'light' | 'dark';
export type ThemePalette = 'default' | 'paper' | 'mono' | 'moonlight';
export type ChatLayout = 'editorial' | 'bubble';
export type UiScale = 'auto' | 'compact' | 'large';
export type SidebarTab = 'agents' | 'groups' | 'sessions';
export type ApprovalMode = 'smart' | 'manual' | 'off';
export type SettingsScope = 'single' | 'all';
export type ChatInspectorTab = 'overview' | 'workspace' | 'artifacts' | 'preview' | 'info' | 'files' | 'changes' | 'timeline';

export interface SplitPreviewTarget {
  kind: 'file' | 'html' | 'diff' | 'markdown' | 'image';
  title: string;
  subtitle?: string;
  content: string;
  path?: string;
}
export type SettingsSectionId =
  | 'overview'
  | 'model-main'
  | 'model-fallback'
  | 'model-aux'
  | 'model-delegation'
  | 'model-endpoints'
  | 'chat-behavior'
  | 'workspace'
  | 'security'
  | 'browser'
  | 'voice'
  | 'general'
  | 'profiles'
  | 'skills'
  | 'plugins'
  | 'mcp'
  | 'channels'
  | 'pairing'
  | 'keys'
  | 'memory-config'
  | 'memory'
  | 'analytics'
  | 'system'
  | 'logs'
  | 'config-structured'
  | 'config-yaml';

export interface OpenSessionTab {
  id: string;
  title: string;
  profile: string;
}

interface UiState {
  theme: ThemeMode;
  palette: ThemePalette;
  chatLayout: ChatLayout;
  uiScale: UiScale;
  motionLevel: MotionLevel;
  sidebarOpen: boolean;
  leftSidebarWidth: number;
  leftSidebarRail: boolean;
  sidebarTab: SidebarTab;
  approvalMode: ApprovalMode;
  activeProfile: string;
  openTabs: OpenSessionTab[];
  commandPaletteOpen: boolean;
  modelPickerOpen: boolean;
  instanceModalOpen: boolean;
  createBotOpen: boolean;
  createGroupOpen: boolean;
  settingsOpen: boolean;
  settingsSection: SettingsSectionId;
  settingsScope: SettingsScope;
  rightPanelOpen: boolean;
  rightPanelTab: ChatInspectorTab;
  rightPanelWidth: number;
  splitPreview: SplitPreviewTarget | null;
  desktopNotifications: boolean;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setPalette: (palette: ThemePalette) => void;
  setChatLayout: (layout: ChatLayout) => void;
  setUiScale: (scale: UiScale) => void;
  setMotionLevel: (level: MotionLevel) => void;
  setSidebarOpen: (v: boolean) => void;
  toggleSidebar: () => void;
  setLeftSidebarWidth: (w: number) => void;
  setLeftSidebarRail: (rail: boolean) => void;
  toggleLeftSidebarRail: () => void;
  setSidebarTab: (t: SidebarTab) => void;
  setApprovalMode: (m: ApprovalMode) => void;
  setActiveProfile: (p: string) => void;
  openSessionTab: (tab: OpenSessionTab) => void;
  updateSessionTabTitle: (id: string, title: string) => void;
  closeSessionTab: (id: string) => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setModelPickerOpen: (v: boolean) => void;
  setInstanceModalOpen: (v: boolean) => void;
  setCreateBotOpen: (v: boolean) => void;
  setCreateGroupOpen: (v: boolean) => void;
  openSettings: (section?: SettingsSectionId) => void;
  closeSettings: () => void;
  setSettingsSection: (section: SettingsSectionId) => void;
  setSettingsScope: (scope: SettingsScope) => void;
  setRightPanelOpen: (v: boolean) => void;
  setRightPanelTab: (t: ChatInspectorTab) => void;
  setRightPanelWidth: (w: number) => void;
  openSplitPreview: (target: SplitPreviewTarget) => void;
  closeSplitPreview: () => void;
  setDesktopNotifications: (v: boolean) => void;
}

function applyDomTheme(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#121214' : '#ffffff');
  requestAnimationFrame(() => syncNativeSystemBars(theme === 'dark'));
}

function applyDomMotion(level: MotionLevel) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.motion = level;
}

function applyDomPalette(palette: ThemePalette) {
  if (typeof document === 'undefined') return;
  const safe: ThemePalette =
    palette === 'paper' || palette === 'mono' || palette === 'moonlight' ? palette : 'default';
  if (safe === 'default') delete document.documentElement.dataset.palette;
  else document.documentElement.dataset.palette = safe;
  requestAnimationFrame(() =>
    syncNativeSystemBars(document.documentElement.classList.contains('dark')),
  );
}

function applyDomUiScale(scale: UiScale) {
  if (typeof document === 'undefined') return;
  if (scale === 'auto') delete document.documentElement.dataset.uiScale;
  else document.documentElement.dataset.uiScale = scale;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      palette: 'default',
      chatLayout: 'editorial',
      uiScale: 'auto',
      motionLevel: isNativeAndroid() ? 'normal' : 'lively',
      sidebarOpen: true,
      leftSidebarWidth: 264,
      leftSidebarRail: false,
      sidebarTab: 'agents',
      approvalMode: 'smart',
      activeProfile: 'default',
      openTabs: [],
      commandPaletteOpen: false,
      modelPickerOpen: false,
      instanceModalOpen: false,
      createBotOpen: false,
      createGroupOpen: false,
      settingsOpen: false,
      settingsSection: 'overview',
      settingsScope: 'single',
      rightPanelOpen: typeof window !== 'undefined' ? window.innerWidth >= 1280 : true,
      rightPanelTab: 'overview',
      rightPanelWidth: 316,
      splitPreview: null,
      desktopNotifications: false,

      setTheme: (theme) => {
        applyDomTheme(theme);
        set({ theme });
      },
      toggleTheme: () => {
        const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
        applyDomTheme(next);
        set({ theme: next });
      },
      setPalette: (palette) => {
        applyDomPalette(palette);
        set({ palette });
      },
      setChatLayout: (chatLayout) => set({ chatLayout }),
      setUiScale: (uiScale) => {
        applyDomUiScale(uiScale);
        set({ uiScale });
      },
      setMotionLevel: (motionLevel) => {
        applyDomMotion(motionLevel);
        set({ motionLevel });
      },
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setLeftSidebarWidth: (w) => set({ leftSidebarWidth: Math.round(Math.max(210, Math.min(360, w))) }),
      setLeftSidebarRail: (leftSidebarRail) => set({ leftSidebarRail }),
      toggleLeftSidebarRail: () => set((s) => ({ leftSidebarRail: !s.leftSidebarRail })),
      setSidebarTab: (sidebarTab) => set({ sidebarTab }),
      setApprovalMode: (approvalMode) => set({ approvalMode }),
      setActiveProfile: (activeProfile) => set({ activeProfile: activeProfile || 'default' }),

      openSessionTab: (tab) =>
        set((s) => {
          const exists = s.openTabs.find((t) => t.id === tab.id);
          if (exists) {
            return { openTabs: s.openTabs.map((t) => (t.id === tab.id ? { ...t, ...tab } : t)) };
          }
          return { openTabs: [...s.openTabs, tab].slice(-8) };
        }),
      updateSessionTabTitle: (id, title) =>
        set((s) => ({
          openTabs: s.openTabs.map((t) => (t.id === id ? { ...t, title } : t)),
        })),
      closeSessionTab: (id) =>
        set((s) => ({ openTabs: s.openTabs.filter((t) => t.id !== id) })),

      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
      setModelPickerOpen: (modelPickerOpen) => set({ modelPickerOpen }),
      setInstanceModalOpen: (instanceModalOpen) => set({ instanceModalOpen }),
      setCreateBotOpen: (createBotOpen) => set({ createBotOpen }),
      setCreateGroupOpen: (createGroupOpen) => set({ createGroupOpen }),
      openSettings: (section) =>
        set((s) => ({
          settingsOpen: true,
          settingsSection: section ?? s.settingsSection,
        })),
      closeSettings: () => set({ settingsOpen: false }),
      setSettingsSection: (settingsSection) => set({ settingsSection }),
      setSettingsScope: (settingsScope) => set({ settingsScope }),
      setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
      setRightPanelTab: (rightPanelTab) => set({ rightPanelTab }),
      setRightPanelWidth: (w) => set({ rightPanelWidth: Math.round(Math.max(280, Math.min(580, w))) }),
      openSplitPreview: (target) =>
        set((s) => ({
          splitPreview: target,
          rightPanelOpen: true,
          rightPanelTab: 'preview',
          rightPanelWidth: Math.max(s.rightPanelWidth, 420),
        })),
      closeSplitPreview: () =>
        set((s) => ({
          splitPreview: null,
          rightPanelTab: s.rightPanelTab === 'preview' ? 'overview' : s.rightPanelTab,
        })),
      setDesktopNotifications: (desktopNotifications) => set({ desktopNotifications }),
    }),
    {
      name: 'hermes-next-ui-v2',
      partialize: (s) => ({
        theme: s.theme,
        palette: s.palette,
        chatLayout: s.chatLayout,
        uiScale: s.uiScale,
        motionLevel: s.motionLevel,
        leftSidebarWidth: s.leftSidebarWidth,
        leftSidebarRail: s.leftSidebarRail,
        sidebarTab: s.sidebarTab,
        approvalMode: s.approvalMode,
        activeProfile: s.activeProfile,
        rightPanelOpen: s.rightPanelOpen,
        rightPanelTab: s.rightPanelTab === 'preview' ? 'overview' : s.rightPanelTab,
        rightPanelWidth: s.rightPanelWidth,
        desktopNotifications: s.desktopNotifications,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyDomTheme(state.theme);
          applyDomPalette(state.palette ?? 'default');
          applyDomUiScale(state.uiScale ?? 'auto');
          applyDomMotion(state.motionLevel ?? (isNativeAndroid() ? 'normal' : 'lively'));
          if (typeof window !== 'undefined' && window.innerWidth < 1280 && state.rightPanelOpen) {
            state.setRightPanelOpen(false);
          }
        } else {
          applyDomMotion('lively');
        }
      },
    },
  ),
);
