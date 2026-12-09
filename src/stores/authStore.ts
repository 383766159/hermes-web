import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Connection } from '@/types/gateway';
import {
  logoutNativeSession,
  mergeCookieJar,
  probeNativeAndroidSession,
  probeSameOriginSession,
  requestNativeReauth,
} from '@/lib/api';
import { isNativeAndroid } from '@/lib/nativeBridge';
import { wsPool } from '@/lib/ws';
import { clearQuerySnapshot, queryClient } from '@/lib/queryClient';
import { useUiStore } from '@/stores/uiStore';

interface AuthState {
  connection: Connection | null;
  probing: boolean;
  defaultBaseUrl: string;
  setConnection: (conn: Connection | null) => void;
  updateJar: (jar: string) => void;
  logout: () => void;
  initProbe: () => Promise<void>;
  refreshNativeSession: () => Promise<boolean>;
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
        if (!cur || !jar) return;
        const merged = mergeCookieJar(cur.jar, jar);
        if (merged !== cur.jar) {
          set({ connection: { ...cur, jar: merged } });
        }
      },
      logout: () => {
        void logoutNativeSession();
        wsPool.closeAll();
        clearQuerySnapshot();
        queryClient.clear();
        set({ connection: null, probing: false });
      },
      refreshNativeSession: async () => {
        if (!isNativeAndroid()) return false;
        const refreshed = await requestNativeReauth();
        if (refreshed) {
          const cur = get().connection;
          set({
            connection: cur
              ? { ...cur, ...refreshed, jar: mergeCookieJar(cur.jar, refreshed.jar) }
              : refreshed,
          });
          return true;
        }
        return false;
      },
      initProbe: async () => {
        const activeProf = useUiStore.getState().activeProfile || 'default';
        const existing = get().connection;

        // Instant 0ms startup when persisted connection already exists: render immediately,
        // connect WS right away, and reconcile Keystore vault silently in the background!
        if (existing) {
          set({ probing: false });
          void wsPool.ensureConnected(activeProf);
          if (activeProf !== 'default') void wsPool.ensureConnected('default');
          if (isNativeAndroid()) {
            void probeNativeAndroidSession().then((nativeConn) => {
              if (!nativeConn) return;
              const cur = get().connection;
              if (!cur) return;
              const mergedConn: Connection =
                cur.baseUrl === nativeConn.baseUrl
                  ? { ...cur, ...nativeConn, jar: mergeCookieJar(cur.jar, nativeConn.jar) }
                  : nativeConn;
              set({ connection: mergedConn });
            });
          }
          return;
        }

        // No localStorage connection yet -> check Android Keystore vault (e.g. after WebView storage clear)
        if (isNativeAndroid()) {
          const nativeConn = await probeNativeAndroidSession();
          if (nativeConn) {
            set({ connection: nativeConn, probing: false });
            void wsPool.ensureConnected(activeProf);
            if (activeProf !== 'default') void wsPool.ensureConnected('default');
            return;
          }
        }

        const detected = await probeSameOriginSession();
        if (detected) {
          set({ connection: detected, probing: false });
          void wsPool.ensureConnected(activeProf);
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
