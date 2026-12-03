import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Connection } from '@/types/gateway';
import { probeSameOriginSession } from '@/lib/api';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';

interface AuthState {
  connection: Connection | null;
  probing: boolean;
  defaultBaseUrl: string;
  setConnection: (conn: Connection | null) => void;
  updateJar: (jar: string) => void;
  logout: () => void;
  initProbe: () => Promise<void>;
}

function detectDefaultBase(): string {
  const envDefault = import.meta.env.VITE_DEFAULT_GATEWAY_URL?.trim();
  if (typeof window === 'undefined') return envDefault || 'http://127.0.0.1:9119';
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    return envDefault || 'http://127.0.0.1:9119';
  }
  return window.location.origin;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      connection: null,
      probing: true,
      defaultBaseUrl: detectDefaultBase(),
      setConnection: (conn) => {
        set({ connection: conn, probing: false });
        if (conn) {
          void wsPool.ensureConnected('default');
        } else {
          wsPool.closeAll();
          queryClient.clear();
        }
      },
      updateJar: (jar) => {
        const cur = get().connection;
        if (!cur) return;
        set({ connection: { ...cur, jar } });
      },
      logout: () => {
        wsPool.closeAll();
        queryClient.clear();
        set({ connection: null, probing: false });
      },
      initProbe: async () => {
        const existing = get().connection;
        if (existing) {
          set({ probing: false });
          void wsPool.ensureConnected('default');
          return;
        }
        const detected = await probeSameOriginSession();
        if (detected) {
          set({ connection: detected, probing: false });
          void wsPool.ensureConnected('default');
        } else {
          set({ probing: false });
        }
      },
    }),
    {
      name: 'hermes-next-auth-v1',
      partialize: (s) => ({ connection: s.connection }),
    },
  ),
);

wsPool.configure(() => useAuthStore.getState().connection);
