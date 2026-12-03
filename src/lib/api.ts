import type { Connection } from '@/types/gateway';
import { useAuthStore } from '@/stores/authStore';

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

export function trimSlash(s: string): string {
  return s.trim().replace(/\/+$/, '');
}

export function isSameOrigin(baseUrl: string): boolean {
  if (!baseUrl) return false;
  try {
    return new URL(trimSlash(baseUrl)).origin === window.location.origin;
  } catch {
    return false;
  }
}

export function withProfile(path: string, profile?: string | null): string {
  if (!profile || profile === 'default') return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}profile=${encodeURIComponent(profile)}`;
}

function extractErrorDetail(text: string, fallback: string): string {
  if (!text) return fallback;
  try {
    const parsed = JSON.parse(text) as { detail?: unknown; error?: unknown; message?: unknown };
    const raw = parsed?.detail ?? parsed?.error ?? parsed?.message;
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (Array.isArray(raw) && raw.length > 0) {
      return raw
        .map((item: any) => (item?.msg ? `${(item.loc ?? []).join('.')}: ${item.msg}` : JSON.stringify(item)))
        .join('; ');
    }
    if (raw && typeof raw === 'object') return JSON.stringify(raw);
  } catch {
    const trimmed = text.trim();
    if (trimmed) return trimmed.slice(0, 220);
  }
  return fallback;
}

function buildRequestUrl(conn: Connection, path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return isSameOrigin(conn.baseUrl) ? normalized : `/__gw${normalized}`;
}

function buildHeaders(conn: Connection, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { accept: 'application/json', ...extra };
  if (conn.token) {
    headers['x-hermes-session-token'] = conn.token;
  }
  if (!isSameOrigin(conn.baseUrl)) {
    headers['x-hermes-base'] = trimSlash(conn.baseUrl);
    if (conn.jar) headers['x-hermes-jar'] = conn.jar;
  }
  return headers;
}

export async function loginWithPassword(
  baseUrl: string,
  username: string,
  password: string,
): Promise<{ ok: true; connection: Connection } | { ok: false; error: string }> {
  const base = trimSlash(baseUrl);
  const same = isSameOrigin(base);

  try {
    if (same) {
      const res = await fetch('/auth/password-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ provider: 'basic', username, password, next: '/new/' }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const hint =
          res.status === 401 || res.status === 403
            ? '用户名或密码错误'
            : extractErrorDetail(text, `登录失败 (HTTP ${res.status})`);
        return { ok: false, error: hint };
      }
      return { ok: true, connection: { baseUrl: base, jar: '', username } };
    }

    const res = await fetch('/__gw/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ base, username, password, provider: 'basic' }),
    });
    const data = (await res.json()) as { ok?: boolean; base?: string; jar?: string; error?: string };
    if (!data.ok || !data.jar) {
      return { ok: false, error: data.error || '登录失败，请检查网关地址与凭据' };
    }
    return {
      ok: true,
      connection: { baseUrl: data.base || base, jar: data.jar, username },
    };
  } catch (err) {
    return { ok: false, error: `连接失败：${(err as Error).message}` };
  }
}

export async function loginWithToken(
  baseUrl: string,
  token: string,
): Promise<{ ok: true; connection: Connection } | { ok: false; error: string }> {
  const conn: Connection = { baseUrl: trimSlash(baseUrl), jar: '', token: token.trim(), username: 'token' };
  try {
    await rawRequest<unknown>(conn, '/api/sessions?limit=1');
    return { ok: true, connection: conn };
  } catch (err) {
    return { ok: false, error: `令牌校验失败：${(err as Error).message}` };
  }
}

/** Check whether the current browser origin already holds a valid Hermes cookie session. */
export async function probeSameOriginSession(): Promise<Connection | null> {
  if (typeof window === 'undefined') return null;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return null;
  try {
    const res = await fetch('/api/sessions?limit=1', {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        return { baseUrl: window.location.origin, jar: '', username: 'admin' };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function rawRequest<T>(conn: Connection, path: string, init: RequestInit = {}): Promise<T> {
  const url = buildRequestUrl(conn, path);
  const same = isSameOrigin(conn.baseUrl);
  const res = await fetch(url, {
    ...init,
    credentials: same ? 'include' : 'same-origin',
    headers: buildHeaders(conn, (init.headers as Record<string, string>) ?? {}),
  });

  // Update cookie jar if refreshed via dev proxy
  const freshJar = res.headers.get('x-hermes-jar');
  if (freshJar && !same) {
    useAuthStore.getState().updateJar(freshJar);
  }

  const text = await res.text();
  if (!res.ok) {
    const detail = extractErrorDetail(text, `${res.status} ${res.statusText}`);
    throw new GatewayError(detail, res.status, text.slice(0, 600));
  }
  if (!text) return undefined as unknown as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

function requireConn(): Connection {
  const conn = useAuthStore.getState().connection;
  if (!conn) throw new GatewayError('网关未连接', 401);
  return conn;
}

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return rawRequest<T>(requireConn(), path, { method: 'GET', signal });
}

export function apiPost<T>(path: string, body: unknown = {}, signal?: AbortSignal): Promise<T> {
  return rawRequest<T>(requireConn(), path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
}

export function apiPut<T>(path: string, body: unknown = {}): Promise<T> {
  return rawRequest<T>(requireConn(), path, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function apiPatch<T>(path: string, body: unknown = {}): Promise<T> {
  return rawRequest<T>(requireConn(), path, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function apiDel<T>(path: string): Promise<T> {
  return rawRequest<T>(requireConn(), path, { method: 'DELETE' });
}

export function apiDelBody<T>(path: string, body: unknown): Promise<T> {
  return rawRequest<T>(requireConn(), path, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function apiGetBlob(path: string): Promise<{ blob: Blob; contentType: string }> {
  const conn = requireConn();
  const url = buildRequestUrl(conn, path);
  const same = isSameOrigin(conn.baseUrl);
  const res = await fetch(url, {
    method: 'GET',
    credentials: same ? 'include' : 'same-origin',
    headers: buildHeaders(conn, { accept: '*/*' }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new GatewayError(extractErrorDetail(text, `HTTP ${res.status}`), res.status);
  }
  const blob = await res.blob();
  return { blob, contentType: res.headers.get('content-type') || blob.type || 'application/octet-stream' };
}

export async function apiUploadForm<T>(path: string, formData: FormData): Promise<T> {
  const conn = requireConn();
  const url = buildRequestUrl(conn, path);
  const same = isSameOrigin(conn.baseUrl);
  const headers = buildHeaders(conn);
  delete headers['content-type']; // Let browser set multipart boundary
  const res = await fetch(url, {
    method: 'POST',
    credentials: same ? 'include' : 'same-origin',
    headers,
    body: formData,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new GatewayError(extractErrorDetail(text, `HTTP ${res.status}`), res.status, text);
  }
  return text ? (JSON.parse(text) as T) : (undefined as unknown as T);
}
