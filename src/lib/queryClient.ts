import { QueryClient } from '@tanstack/react-query';

const SNAPSHOT_KEY = 'hermes-next-qcache-v1';
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SNAPSHOT_MAX_BYTES = 280_000;

interface CachedQueryEntry {
  key: readonly unknown[];
  data: unknown;
  updatedAt: number;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 25_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error: any) => {
        const status = error?.status;
        if (status === 401 || status === 403 || status === 404 || status === 422) return false;
        return failureCount < 1;
      },
    },
    mutations: {
      retry: false,
    },
  },
});

function trimValueForCache(key: readonly unknown[], data: unknown): unknown {
  const head = String(key[0] ?? '');
  if (head === 'session-messages' && Array.isArray(data)) {
    // Keep last 45 messages and strip huge inline base64 data URLs so localStorage stays tiny & instant
    return data.slice(-45).map((m: any) => {
      if (!m || typeof m !== 'object') return m;
      const copy: Record<string, any> = { ...m };
      if (typeof copy.content === 'string' && copy.content.length > 16_000) {
        copy.content = copy.content.slice(0, 16_000);
      } else if (Array.isArray(copy.content)) {
        copy.content = copy.content.filter((part: any) => {
          const url = part?.image_url?.url || part?.url || part?.data_url || '';
          return !(typeof url === 'string' && url.startsWith('data:image/') && url.length > 8_000);
        });
      }
      if (typeof copy.reasoning === 'string' && copy.reasoning.length > 6_000) {
        copy.reasoning = copy.reasoning.slice(0, 6_000);
      }
      return copy;
    });
  }
  if (head === 'sessions' && Array.isArray(data)) {
    return data.slice(0, 50);
  }
  return data;
}

function hydrateQuerySnapshot() {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as CachedQueryEntry[];
    if (!Array.isArray(entries)) return;
    const now = Date.now();
    for (const entry of entries) {
      if (!entry || !Array.isArray(entry.key) || entry.data === undefined) continue;
      if (now - (entry.updatedAt || 0) > SNAPSHOT_MAX_AGE_MS) continue;
      // Mark updatedAt slightly stale so UI paints IMMEDIATELY from cache while silently revalidating fresh data!
      queryClient.setQueryData(entry.key, entry.data, { updatedAt: Math.min(entry.updatedAt, now - 30_000) });
    }
  } catch {
    // ignore corrupt snapshot
  }
}

let saveTimer: number | null = null;

function scheduleSaveSnapshot() {
  if (typeof window === 'undefined') return;
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    try {
      const queries = queryClient.getQueryCache().getAll();
      const entries: CachedQueryEntry[] = [];
      // Track only the single most recently updated session-messages query to stay super compact
      let newestMessages: CachedQueryEntry | null = null;

      for (const q of queries) {
        if (q.state.status !== 'success' || q.state.data === undefined) continue;
        const head = String(q.queryKey[0] ?? '');
        if (head === 'profiles' || head === 'sessions' || head === 'model-info' || head === 'groups') {
          entries.push({
            key: q.queryKey,
            data: trimValueForCache(q.queryKey, q.state.data),
            updatedAt: q.state.dataUpdatedAt || Date.now(),
          });
        } else if (head === 'session-messages') {
          const ts = q.state.dataUpdatedAt || 0;
          if (!newestMessages || ts > newestMessages.updatedAt) {
            newestMessages = {
              key: q.queryKey,
              data: trimValueForCache(q.queryKey, q.state.data),
              updatedAt: ts || Date.now(),
            };
          }
        }
      }
      if (newestMessages) entries.push(newestMessages);

      let serialized = JSON.stringify(entries);
      if (serialized.length > SNAPSHOT_MAX_BYTES && newestMessages) {
        // Drop messages if unusually large, keep profiles/sessions/model instant
        serialized = JSON.stringify(entries.filter((e) => e !== newestMessages));
      }
      if (serialized.length <= SNAPSHOT_MAX_BYTES) {
        window.localStorage.setItem(SNAPSHOT_KEY, serialized);
      }
    } catch {
      // ignore quota errors
    }
  }, 900);
}

export function clearQuerySnapshot() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // ignore
  }
}

hydrateQuerySnapshot();

if (typeof window !== 'undefined') {
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action?.type === 'success') {
      const head = String(event.query.queryKey[0] ?? '');
      if (
        head === 'profiles' ||
        head === 'sessions' ||
        head === 'model-info' ||
        head === 'groups' ||
        head === 'session-messages'
      ) {
        scheduleSaveSnapshot();
      }
    }
  });
}
