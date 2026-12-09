import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { syncNativeSystemBars } from '@/lib/nativeBridge';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/pages/LoginPage';
import { ChatPage } from '@/pages/ChatPage';
import { HermesLogo } from '@/components/ui/HermesLogo';
import { Skeleton } from '@/components/ui/EmptyState';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

const GroupChatsPage = lazy(() => import('@/pages/GroupChatsPage').then((m) => ({ default: m.GroupChatsPage })));
const InboxPage = lazy(() => import('@/pages/InboxPage').then((m) => ({ default: m.InboxPage })));
const SessionsPage = lazy(() => import('@/pages/SessionsPage').then((m) => ({ default: m.SessionsPage })));

// Tools Hub ("更多")
const ToolsShell = lazy(() => import('@/pages/tools/ToolsShell').then((m) => ({ default: m.ToolsShell })));
const KanbanPanel = lazy(() => import('@/pages/tools/KanbanPanel').then((m) => ({ default: m.KanbanPanel })));
const FilesGitPanel = lazy(() => import('@/pages/tools/FilesGitPanel').then((m) => ({ default: m.FilesGitPanel })));
const CronPanel = lazy(() => import('@/pages/tools/CronPanel').then((m) => ({ default: m.CronPanel })));
const AnalyticsPanel = lazy(() => import('@/pages/tools/AnalyticsPanel').then((m) => ({ default: m.AnalyticsPanel })));
const MemoryPanel = lazy(() => import('@/pages/tools/MemoryPanel').then((m) => ({ default: m.MemoryPanel })));
const LogsPanel = lazy(() => import('@/pages/tools/LogsPanel').then((m) => ({ default: m.LogsPanel })));

// Settings Center ("设置")
const SettingsShell = lazy(() => import('@/pages/settings/SettingsShell').then((m) => ({ default: m.SettingsShell })));
const GeneralSettingsPanel = lazy(() => import('@/pages/settings/GeneralSettingsPanel').then((m) => ({ default: m.GeneralSettingsPanel })));
const ModelsSettingsPanel = lazy(() => import('@/pages/settings/ModelsSettingsPanel').then((m) => ({ default: m.ModelsSettingsPanel })));
const ProfilesSettingsPanel = lazy(() => import('@/pages/settings/ProfilesSettingsPanel').then((m) => ({ default: m.ProfilesSettingsPanel })));
const CapabilitiesSettingsPanel = lazy(() => import('@/pages/settings/CapabilitiesSettingsPanel').then((m) => ({ default: m.CapabilitiesSettingsPanel })));
const McpSettingsPanel = lazy(() => import('@/pages/settings/McpSettingsPanel').then((m) => ({ default: m.McpSettingsPanel })));
const ChannelsSettingsPanel = lazy(() => import('@/pages/settings/ChannelsSettingsPanel').then((m) => ({ default: m.ChannelsSettingsPanel })));
const KeysSettingsPanel = lazy(() => import('@/pages/settings/KeysSettingsPanel').then((m) => ({ default: m.KeysSettingsPanel })));
const SystemSettingsPanel = lazy(() => import('@/pages/settings/SystemSettingsPanel').then((m) => ({ default: m.SystemSettingsPanel })));
const ConfigSettingsPanel = lazy(() => import('@/pages/settings/ConfigSettingsPanel').then((m) => ({ default: m.ConfigSettingsPanel })));

function PageLoader() {
  return (
    <div className="p-8 max-w-4xl mx-auto space-y-4">
      <Skeleton className="h-8 w-44" />
      <Skeleton className="h-36 w-full" />
    </div>
  );
}

export function App() {
  const connection = useAuthStore((s) => s.connection);
  const probing = useAuthStore((s) => s.probing);
  const initProbe = useAuthStore((s) => s.initProbe);
  const theme = useUiStore((s) => s.theme);
  const palette = useUiStore((s) => s.palette);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#121214' : '#ffffff');
    requestAnimationFrame(() => syncNativeSystemBars(theme === 'dark'));
  }, [theme, palette]);

  useEffect(() => {
    void initProbe();
  }, [initProbe]);

  const base = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

  if (probing) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-[var(--bg-canvas)] safe-area-y">
        <div className="flex flex-col items-center gap-3">
          <HermesLogo size={44} className="shadow-sm rounded-[12px]" />
          <span className="font-serif-brand text-xl font-bold">Hermes</span>
          <span className="text-xs text-[var(--text-muted)]">正在连接…</span>
        </div>
      </div>
    );
  }

  return (
    <>
      <Toaster
        position="bottom-right"
        theme={theme}
        toastOptions={{
          style: {
            borderRadius: '12px',
            border: '1px solid var(--border-subtle)',
          },
        }}
      />
      {!connection ? (
        <LoginPage />
      ) : (
        <BrowserRouter basename={base}>
          <ErrorBoundary>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route element={<AppShell />}>
                  {/* Chat-first default landing! */}
                  <Route index element={<ChatPage />} />
                  <Route path="chat" element={<ChatPage />} />
                  <Route path="chat/:sessionId" element={<ChatPage />} />
                  <Route path="groups" element={<GroupChatsPage />} />
                  <Route path="groups/:roomId" element={<GroupChatsPage />} />
                  <Route path="inbox" element={<InboxPage />} />

                  {/* More / Workspace Tools */}
                  <Route path="tools" element={<ToolsShell />}>
                    <Route index element={<Navigate to="/tools/kanban" replace />} />
                    <Route path="kanban" element={<KanbanPanel />} />
                    <Route path="files" element={<FilesGitPanel />} />
                    <Route path="cron" element={<CronPanel />} />
                    <Route path="analytics" element={<AnalyticsPanel />} />
                    <Route path="memory" element={<MemoryPanel />} />
                    <Route path="logs" element={<LogsPanel />} />
                    <Route path="sessions" element={<SessionsPage />} />
                  </Route>

                  {/* Unified Settings & Configuration Center */}
                  <Route path="settings" element={<SettingsShell />}>
                    <Route index element={<Navigate to="/settings/general" replace />} />
                    <Route path="general" element={<GeneralSettingsPanel />} />
                    <Route path="models" element={<ModelsSettingsPanel />} />
                    <Route path="profiles" element={<ProfilesSettingsPanel />} />
                    <Route path="capabilities" element={<CapabilitiesSettingsPanel />} />
                    <Route path="mcp" element={<McpSettingsPanel />} />
                    <Route path="channels" element={<ChannelsSettingsPanel />} />
                    <Route path="keys" element={<KeysSettingsPanel />} />
                    <Route path="system" element={<SystemSettingsPanel />} />
                    <Route path="config" element={<ConfigSettingsPanel />} />
                  </Route>

                  <Route path="*" element={<Navigate to="/chat" replace />} />
                </Route>
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </BrowserRouter>
      )}
    </>
  );
}
