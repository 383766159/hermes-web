import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { apiGet, withProfile } from '@/lib/api';
import { asList } from '@/lib/format';
import { isNativeAndroid } from '@/lib/nativeBridge';
import { wsPool } from '@/lib/ws';
import type {
  AnalyticsUsageResponse,
  DashboardPluginManifest,
  GatewayStatus,
  GroupRoomSummary,
  ModelInfo,
  ModelOptionsResponse,
  ProfileItem,
  SessionMessage,
  SessionSummary,
  SystemStats,
} from '@/types/gateway';
import { useAuthStore } from '@/stores/authStore';

/** Convert numeric unix timestamps (seconds or ms) or ISO date strings safely into epoch ms. */
export function toEpochMs(v?: number | string | null): number {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return 0;
    return v < 1e12 ? v * 1000 : v;
  }
  const num = Number(v);
  if (Number.isFinite(num) && num > 0) {
    return num < 1e12 ? num * 1000 : num;
  }
  const parsed = Date.parse(v);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Return the most recent activity timestamp (ms) for a session. */
export function sessionRecencyMs(s: SessionSummary & { last_active?: number | string | null }): number {
  return Math.max(
    toEpochMs(s.updated_at),
    toEpochMs(s.last_active),
    toEpochMs(s.ended_at),
    toEpochMs(s.started_at),
  );
}

/** Pick the strictly most recently updated non-archived/non-hidden session (ignoring pinned order). */
export function pickLatestSession(list: SessionSummary[]): SessionSummary | undefined {
  let best: SessionSummary | undefined;
  let bestTs = -1;
  for (const s of list) {
    if (s.archived || s.hidden) continue;
    const ts = sessionRecencyMs(s);
    if (!best || ts > bestTs) {
      best = s;
      bestTs = ts;
    }
  }
  return best;
}

/** Fetch the strictly newest non-archived session directly from the gateway for a specific profile. */
export async function fetchLatestSessionForProfile(profile = 'default'): Promise<SessionSummary | undefined> {
  const qs = new URLSearchParams({ limit: '15', order: 'recent', archived: 'exclude' });
  const res = await apiGet<unknown>(withProfile(`/api/sessions?${qs.toString()}`, profile));
  const list = asList<SessionSummary>(res, 'sessions', 'items');
  return pickLatestSession(list);
}

export function useGatewayStatus() {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['gateway-status'],
    queryFn: () => apiGet<GatewayStatus>('/api/status'),
    enabled: connected,
    staleTime: 25_000,
    refetchInterval: 45_000,
    placeholderData: keepPreviousData,
  });
}

export function useSystemStats() {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['system-stats'],
    queryFn: () => apiGet<SystemStats>('/api/system/stats'),
    enabled: connected,
    staleTime: 20_000,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useProfileConfig(profile = 'default') {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['config-structured', profile],
    queryFn: () => apiGet<Record<string, any>>(withProfile('/api/config', profile)),
    enabled: connected,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useModelInfo(profile = 'default') {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['model-info', profile],
    queryFn: () => apiGet<ModelInfo>(withProfile('/api/model/info', profile)),
    enabled: connected,
    staleTime: 45_000,
    placeholderData: keepPreviousData,
  });
}

export function useModelOptions(profile = 'default', includeUnconfigured = false) {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['model-options', profile, includeUnconfigured],
    queryFn: () =>
      apiGet<ModelOptionsResponse>(
        withProfile(`/api/model/options?include_unconfigured=${includeUnconfigured ? 1 : 0}&refresh=0`, profile),
      ),
    enabled: connected,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useProfiles() {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['profiles'],
    queryFn: async () => {
      const res = await apiGet<unknown>('/api/profiles');
      const list = asList<ProfileItem>(res, 'profiles', 'items');
      return list.length > 0
        ? list
        : [{ name: 'default', display_name: 'Hermes', is_active: true, is_default: true }];
    },
    enabled: connected,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useSessions(profile = 'default', opts: { limit?: number; archived?: 'exclude' | 'include' | 'only' } = {}) {
  const connected = useAuthStore((s) => Boolean(s.connection));
  const limit = opts.limit ?? 80;
  const archived = opts.archived ?? 'exclude';

  return useQuery({
    queryKey: ['sessions', profile, limit, archived],
    queryFn: async () => {
      const qs = new URLSearchParams({ limit: String(limit), order: 'recent', archived });
      const res = await apiGet<unknown>(withProfile(`/api/sessions?${qs.toString()}`, profile));
      const list = asList<SessionSummary>(res, 'sessions', 'items');
      // Always sort pinned sessions to the top, then most recent timestamp
      return [...list].sort((a, b) => {
        const ap = a.pinned ? 1 : 0;
        const bp = b.pinned ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return sessionRecencyMs(b) - sessionRecencyMs(a);
      });
    },
    enabled: connected,
    staleTime: 20_000,
    placeholderData: keepPreviousData,
  });
}

/** Parallel cached latest-session lookup across every Bot profile for the sidebar & instant switching. */
export function useLatestSessionsByProfile(profileNames: string[]) {
  const connected = useAuthStore((s) => Boolean(s.connection));
  const queries = useQueries({
    queries: profileNames.map((prof) => ({
      queryKey: ['latest-session', prof],
      queryFn: () => fetchLatestSessionForProfile(prof),
      enabled: connected && Boolean(prof),
      staleTime: 15_000,
    })),
  });

  const map = new Map<string, SessionSummary>();
  profileNames.forEach((prof, idx) => {
    const data = queries[idx]?.data;
    if (data) map.set(prof, data);
  });
  return map;
}

export function useSessionMessages(sessionId: string | undefined, profile = 'default') {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['session-messages', sessionId, profile],
    queryFn: async () => {
      if (!sessionId) return [] as SessionMessage[];
      // IMPORTANT: Must pass order=latest so sessions with >300 messages never chop off recent turns!
      // On Android mobile WebView, cap at 120 turns for fast transfer & instant JSON parsing.
      const msgLimit = isNativeAndroid() ? 120 : 500;
      const res = await apiGet<{ messages?: SessionMessage[] }>(
        withProfile(`/api/sessions/${encodeURIComponent(sessionId)}/messages?limit=${msgLimit}&order=latest&inline_images=true`, profile),
      );
      return Array.isArray(res?.messages) ? res.messages : asList<SessionMessage>(res, 'messages');
    },
    enabled: connected && Boolean(sessionId),
    staleTime: 15_000,
  });
}

export function useDashboardPlugins() {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['dashboard-plugins'],
    queryFn: async () => {
      const res = await apiGet<unknown>('/api/dashboard/plugins');
      return asList<DashboardPluginManifest>(res, 'plugins', 'items');
    },
    enabled: connected,
    staleTime: 120_000,
    placeholderData: keepPreviousData,
  });
}

export function useGroupRooms() {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['groups'],
    queryFn: async () => {
      const res = await wsPool.listGroups('default');
      return asList<GroupRoomSummary>(res, 'groups', 'rooms', 'items');
    },
    enabled: connected,
    staleTime: 20_000,
    placeholderData: keepPreviousData,
  });
}

export function useAnalyticsUsage(days = 30, profile = 'default') {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['analytics-usage', days, profile],
    queryFn: () =>
      apiGet<AnalyticsUsageResponse>(withProfile(`/api/analytics/usage?days=${days}`, profile)),
    enabled: connected,
    staleTime: 45_000,
    placeholderData: keepPreviousData,
  });
}

// ---- Hermes v1.0.0 Hooks ---------------------------------------------------

export function useInbox(profile = 'default', limit = 50) {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['inbox', profile, limit],
    queryFn: async () => {
      try {
        return await wsPool.listInbox(profile, limit);
      } catch {
        return { items: [], unread_count: 0 };
      }
    },
    enabled: connected,
    staleTime: 25_000,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useSessionWorktrees(sessionId: string | undefined, profile = 'default') {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['session-worktrees', sessionId, profile],
    queryFn: async () => {
      if (!sessionId) return [];
      try {
        const res = await wsPool.getSessionWorktrees(sessionId, profile);
        return Array.isArray(res?.worktrees) ? res.worktrees : [];
      } catch {
        return [];
      }
    },
    enabled: connected && Boolean(sessionId),
    staleTime: 30_000,
  });
}

export function useBotDeliveries(profile = 'default', enabled = true) {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['bot-deliveries', profile],
    queryFn: async () => {
      try {
        const res = await wsPool.listBotDeliveries(profile);
        return Array.isArray(res?.deliveries) ? res.deliveries : [];
      } catch {
        return [];
      }
    },
    enabled: connected && enabled,
    staleTime: 10_000,
    refetchInterval: enabled ? 12_000 : false,
  });
}

export function useMcpRuntimeStatus(profile = 'default') {
  const connected = useAuthStore((s) => Boolean(s.connection));
  return useQuery({
    queryKey: ['mcp-runtime-status', profile],
    queryFn: async () => {
      try {
        const res = await wsPool.getMcpRuntimeStatus(profile);
        return Array.isArray(res?.servers) ? res.servers : [];
      } catch {
        return [];
      }
    },
    enabled: connected,
    staleTime: 30_000,
  });
}
