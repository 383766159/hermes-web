import type { Connect, Plugin } from 'vite';
import http from 'node:http';
import https from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import tls from 'node:tls';
import net from 'node:net';
import type { Duplex } from 'node:stream';

/**
 * Local development / preview proxy for Hermes Gateway.
 *
 * Production builds are served same-origin under your Hermes Gateway reverse proxy (e.g. https://your-gateway.example.com/new/),
 * where browser cookies (__Host-*) and /api/ws work natively with zero proxy.
 *
 * During local `pnpm dev` (localhost:5173 -> remote Hermes Gateway),
 * cross-origin browsers cannot send __Host- cookies or strip Origin on WS.
 * This dev-only Vite plugin handles:
 *   POST /__gw/login           -> <base>/auth/password-login (returns cookie jar)
 *   ANY  /__gw/api/*           -> <base>/api/* (preserves binary Buffer & replays Cookie)
 *   WS   /__gw/ws?base=…       -> byte-level TLS/TCP tunnel to <base>/api/ws?native_dial=browser
 *                                 (strips Origin, forwards Sec-WebSocket-Protocol & profile)
 */

function readBodyBuffer(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function normalizeBase(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let s = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const path = u.pathname.replace(/\/+$/, '');
    return u.origin + (path === '' || path === '/' ? '' : path);
  } catch {
    return null;
  }
}

function upstreamRequest(
  base: string,
  path: string,
  init: { method: string; headers?: Record<string, string>; body?: Buffer },
) {
  const u = new URL(base + path);
  const mod = u.protocol === 'https:' ? https : http;
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const req = mod.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        method: init.method,
        headers: { origin: u.origin, ...init.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.setTimeout(30_000, () => req.destroy(new Error('upstream timeout')));
    req.on('error', reject);
    if (init.body && init.body.length > 0) req.write(init.body);
    req.end();
  });
}

function mergeJarString(prev: string, incoming: string): string {
  const map = new Map<string, string>();
  for (const raw of [prev, incoming]) {
    if (!raw) continue;
    for (const part of raw.split(';')) {
      const trimmed = part.trim();
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function toJar(setCookie: string[] | string | undefined): string {
  const arr = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return arr
    .map((c) => c.split(';')[0].trim())
    .filter((pair) => pair.includes('='))
    .join('; ');
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function handleLogin(req: IncomingMessage, res: ServerResponse) {
  try {
    const raw = (await readBodyBuffer(req)).toString('utf8');
    const body = JSON.parse(raw || '{}') as {
      base?: string;
      username?: string;
      password?: string;
      provider?: string;
    };
    const base = normalizeBase(body.base);
    if (!base) return sendJson(res, 400, { ok: false, error: '无效的网关地址' });
    if (!body.username || !body.password) return sendJson(res, 400, { ok: false, error: '请填写用户名和密码' });

    const payload = Buffer.from(
      JSON.stringify({
        provider: body.provider || 'basic',
        username: body.username,
        password: body.password,
        next: '/',
      }),
      'utf8',
    );

    const out = await upstreamRequest(base, '/auth/password-login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'content-length': String(payload.length),
      },
      body: payload,
    });

    if (out.status !== 200) {
      const hint =
        out.status === 401 || out.status === 403
          ? '用户名或密码错误'
          : out.status === 422
            ? '该网关不接受账号密码登录（provider 不匹配）'
            : `登录失败 (HTTP ${out.status})`;
      return sendJson(res, 200, {
        ok: false,
        status: out.status,
        error: hint,
        detail: out.body.toString('utf8').slice(0, 300),
      });
    }

    const jar = toJar(out.headers['set-cookie']);
    if (!jar) {
      return sendJson(res, 200, { ok: false, status: out.status, error: '登录成功但网关未下发会话 Cookie' });
    }
    return sendJson(res, 200, { ok: true, base, jar });
  } catch (e) {
    return sendJson(res, 200, { ok: false, error: `无法连接网关：${(e as Error).message}` });
  }
}

async function handleProxy(req: IncomingMessage, res: ServerResponse) {
  const base = normalizeBase(req.headers['x-hermes-base']);
  if (!base) return sendJson(res, 400, { error: 'missing x-hermes-base' });
  const jar = typeof req.headers['x-hermes-jar'] === 'string' ? req.headers['x-hermes-jar'] : '';
  const token = typeof req.headers['x-hermes-session-token'] === 'string' ? req.headers['x-hermes-session-token'] : '';

  const path = (req.url ?? '').replace(/^\/__gw/, '');
  const headers: Record<string, string> = {};
  if (jar) headers.cookie = jar;
  if (token) headers['x-hermes-session-token'] = token;

  for (const [k, v] of Object.entries(req.headers)) {
    if (!v) continue;
    const lk = k.toLowerCase();
    if (
      [
        'host',
        'origin',
        'referer',
        'cookie',
        'x-hermes-base',
        'x-hermes-jar',
        'accept-encoding',
        'connection',
        'content-length',
      ].includes(lk)
    ) {
      continue;
    }
    headers[lk] = Array.isArray(v) ? v.join(', ') : v;
  }

  const body =
    req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBodyBuffer(req);
  if (body && body.length > 0) {
    headers['content-length'] = String(body.length);
  }

  try {
    const out = await upstreamRequest(base, path, {
      method: req.method ?? 'GET',
      headers,
      body,
    });
    const fresh = toJar(out.headers['set-cookie']);
    const respHeaders: Record<string, string> = {
      'content-type': (out.headers['content-type'] as string) ?? 'application/json',
      'cache-control': 'no-store',
    };
    if (out.headers['content-disposition']) {
      respHeaders['content-disposition'] = String(out.headers['content-disposition']);
    }
    if (fresh) respHeaders['x-hermes-jar'] = mergeJarString(jar, fresh);

    res.writeHead(out.status, respHeaders);
    res.end(out.body);
  } catch (e) {
    sendJson(res, 502, { error: `上游不可达：${(e as Error).message}` });
  }
}

function headerValue(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
  const url = req.url ?? '';
  if (!url.startsWith('/__gw/ws')) return false;

  const parsed = new URL(url, 'http://127.0.0.1');
  const base = normalizeBase(parsed.searchParams.get('base'));
  const ticket = parsed.searchParams.get('ticket') ?? '';
  const profile = parsed.searchParams.get('profile') ?? '';
  const token = parsed.searchParams.get('token') ?? '';
  const key = headerValue(req, 'sec-websocket-key');
  const proto = headerValue(req, 'sec-websocket-protocol');

  if (!base || !key || (!ticket && !token)) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return true;
  }

  const target = new URL(base);
  const isTls = target.protocol === 'https:';
  const host = target.hostname;
  const port = Number(target.port || (isTls ? 443 : 80));
  const prefix = target.pathname.replace(/\/+$/, '');

  const qs = new URLSearchParams();
  if (token) {
    qs.set('token', token);
  } else {
    qs.set('native_dial', 'browser');
    if (!proto) qs.set('ticket', ticket);
  }
  if (profile) qs.set('profile', profile);
  const path = `${prefix}/api/ws?${qs.toString()}`;

  const upstream: Duplex = isTls
    ? (tls.connect({ host, port, servername: host }) as unknown as Duplex)
    : (net.connect({ host, port }) as unknown as Duplex);

  const fail = (msg: string) => {
    if (!socket.destroyed) {
      socket.end(`HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${msg}`);
    }
    upstream.destroy();
  };

  upstream.on('error', (e) => fail(`upstream: ${(e as Error).message}`));
  upstream.once(isTls ? 'secureConnect' : 'connect', () => {
    const reqLines = [
      `GET ${path} HTTP/1.1`,
      `Host: ${host}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13',
    ];
    if (proto) {
      reqLines.push(`Sec-WebSocket-Protocol: ${proto}`);
    } else if (ticket) {
      reqLines.push(`Sec-WebSocket-Protocol: hermes-gateway-v1, hermes-gateway-ticket.${ticket}`);
    }
    reqLines.push('', '');
    upstream.write(reqLines.join('\r\n'));
    if (head?.length) upstream.write(head);
    (socket as unknown as net.Socket).setNoDelay?.(true);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  socket.on('error', () => upstream.destroy());
  socket.on('close', () => upstream.destroy());
  upstream.on('close', () => socket.destroy());
  return true;
}

function attach(server: {
  middlewares: Connect.Server;
  httpServer?: { on: (event: string, cb: (...args: any[]) => void) => void } | null;
}) {
  server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = req.url ?? '';
    if (url.startsWith('/__gw/login')) return void handleLogin(req, res);
    if (url.startsWith('/__gw/api/') || url.startsWith('/__gw/auth/')) return void handleProxy(req, res);
    next();
  });
  if (!server.httpServer) return;
  server.httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    handleUpgrade(req, socket, head);
  });
}

export function hermesProxyPlugin(): Plugin {
  return {
    name: 'hermes-gateway-proxy',
    configureServer(server) {
      attach(server);
    },
    configurePreviewServer(server) {
      attach(server);
    },
  };
}
