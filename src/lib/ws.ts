import type { Connection, GroupRoomMessage, GroupRoomSummary, SessionSnapshot, SlashCommandItem } from '@/types/gateway';
import { apiDel, apiGet, apiPatch, apiPost, isSameOrigin, requestNativeReauth, trimSlash, withProfile } from './api';
import { isNativeAndroid } from './nativeBridge';
import { uuid } from './format';

export type WsState = 'idle' | 'connecting' | 'open' | 'closed' | 'error';

export interface GatewayEvent {
  type: string;
  payload: Record<string, any>;
  session_id?: string;
  profile?: string;
  seq?: number;
  respond?: (result: unknown) => void;
  reject?: (message: string) => void;
}

type EventListener = (evt: GatewayEvent) => void;
type StateListener = (state: WsState, profile: string) => void;

interface PendingRpc {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
  timer: number;
}

const MUTATION_NEEDS_GENERATION = new Set(['delete', 'rewind', 'reset', 'branch', 'model', 'compress']);

/**
 * Single profile-scoped JSON-RPC 2.0 WebSocket connection to Hermes Gateway.
 * Uses the verified v0.23.4 two-step ticket + subprotocol handshake.
 */
export class ProfileGatewaySocket {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private listeners = new Set<EventListener>();
  private stateListeners = new Set<StateListener>();
  private retry = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private closedByUser = false;
  private hasOpenedOnce = false;
  private connectPromise: Promise<void> | null = null;

  state: WsState = 'idle';
  replayEpoch: string | null = null;
  sessionAuthority = false;
  activeSessionId: string | null = null;
  latestSeqBySession = new Map<string, number>();
  generations = new Map<string, number>();

  constructor(
    private getConn: () => Connection | null,
    readonly profile: string,
  ) {}

  onEvent(fn: EventListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onState(fn: StateListener): () => void {
    this.stateListeners.add(fn);
    fn(this.state, this.profile);
    return () => this.stateListeners.delete(fn);
  }

  private setState(s: WsState) {
    this.state = s;
    this.stateListeners.forEach((fn) => fn(s, this.profile));
  }

  private emit(evt: GatewayEvent) {
    this.listeners.forEach((fn) => fn(evt));
  }

  async connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    if (this.connectPromise) return this.connectPromise;

    const conn = this.getConn();
    if (!conn) {
      this.setState('idle');
      return;
    }

    this.closedByUser = false;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.connectPromise = this.doConnect(conn).finally(() => {
      this.connectPromise = null;
    });
    return this.connectPromise;
  }

  private async doConnect(conn: Connection): Promise<void> {
    this.setState('connecting');
    const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const profParam = this.profile && this.profile !== 'default' ? `&profile=${encodeURIComponent(this.profile)}` : '';

    let ws: WebSocket;
    try {
      if (conn.token) {
        const same = isSameOrigin(conn.baseUrl);
        const url = same
          ? `${scheme}//${window.location.host}/api/ws?token=${encodeURIComponent(conn.token)}${profParam}`
          : `${scheme}//${window.location.host}/__gw/ws?base=${encodeURIComponent(trimSlash(conn.baseUrl))}&token=${encodeURIComponent(conn.token)}${profParam}`;
        ws = new WebSocket(url);
      } else {
        let ticketRes: { ticket?: string } | undefined;
        try {
          ticketRes = await apiPost<{ ticket?: string }>('/api/auth/ws-ticket', {});
        } catch (ticketErr: any) {
          if (isNativeAndroid() && (ticketErr?.status === 401 || ticketErr?.status === 403)) {
            const refreshed = await requestNativeReauth();
            if (refreshed) {
              ticketRes = await apiPost<{ ticket?: string }>('/api/auth/ws-ticket', {});
            } else {
              throw ticketErr;
            }
          } else {
            throw ticketErr;
          }
        }
        const ticket = ticketRes?.ticket;
        if (!ticket) {
          this.setState('error');
          this.emit({ type: 'client.error', payload: { message: '网关未返回 WebSocket ticket' }, profile: this.profile });
          return;
        }
        const subprotocols = ['hermes-gateway-v1', `hermes-gateway-ticket.${ticket}`];
        if (isSameOrigin(conn.baseUrl)) {
          ws = new WebSocket(
            `${scheme}//${window.location.host}/api/ws?native_dial=browser${profParam}`,
            subprotocols,
          );
        } else {
          ws = new WebSocket(
            `${scheme}//${window.location.host}/__gw/ws?base=${encodeURIComponent(trimSlash(conn.baseUrl))}&ticket=${encodeURIComponent(ticket)}${profParam}`,
            subprotocols,
          );
        }
      }
    } catch (err) {
      this.setState('error');
      this.emit({
        type: 'client.error',
        payload: { message: `WS 鉴权失败：${(err as Error).message}` },
        profile: this.profile,
      });
      this.scheduleReconnect();
      return;
    }

    this.ws = ws;

    await new Promise<void>((resolve) => {
      let resolved = false;
      const done = () => {
        if (!resolved) {
          resolved = true;
          resolve();
        }
      };

      const timeout = window.setTimeout(done, 15_000);

      ws.onopen = () => {
        clearTimeout(timeout);
        const isReconnect = this.hasOpenedOnce;
        this.hasOpenedOnce = true;
        this.retry = 0;
        this.setState('open');
        this.startPing();
        // On WS reconnect (e.g. sleep/wake or network blip), the server resets connection.subscriptions;
        // proactively re-resume the active session so events & RPCs never hit permission_denied.
        if (isReconnect && this.activeSessionId) {
          const sid = this.activeSessionId;
          const prof = this.profile && this.profile !== 'default' ? { profile: this.profile } : {};
          void this.call<SessionSnapshot>('session.resume', {
            session_id: sid,
            omit_messages: true,
            ...prof,
          })
            .then((snap) => {
              if (typeof snap?.execution_generation === 'number') {
                this.generations.set(sid, snap.execution_generation);
              }
            })
            .catch(() => undefined);
        }
        done();
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        this.setState('error');
        done();
      };

      ws.onclose = () => {
        clearTimeout(timeout);
        this.stopPing();
        if (this.ws === ws) this.ws = null;
        this.setState('closed');
        this.pending.forEach((p) => {
          clearTimeout(p.timer);
          p.reject(new Error('WebSocket connection closed'));
        });
        this.pending.clear();
        done();
        if (!this.closedByUser) {
          this.scheduleReconnect();
        }
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') this.handleFrame(ev.data);
      };
    });
  }

  private scheduleReconnect() {
    if (this.closedByUser) return;
    // On mobile/Android networks, never permanently give up reconnecting — cap backoff at 15s
    if (!isNativeAndroid() && this.retry >= 8) return;
    const delay = Math.min(15_000, 600 * 2 ** Math.min(this.retry++, 5));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }

  /** Called when the app returns to foreground or network comes back online. */
  wake() {
    if (this.closedByUser) return;
    this.retry = 0;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      // Lightweight heartbeat to verify socket is truly alive after mobile doze/sleep
      void this.call('gateway.ping', {}, 6_000).catch(() => {
        try {
          this.ws?.close();
        } catch {
          // ignore
        }
        this.ws = null;
        void this.connect();
      });
      return;
    }
    if (!this.connectPromise) {
      void this.connect();
    }
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        void this.call('gateway.ping', {}).catch(() => {
          void this.call('ping', {}).catch(() => undefined);
        });
      }
    }, 28_000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private handleFrame(raw: string) {
    const frames: any[] = [];
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) frames.push(...parsed);
      else frames.push(parsed);
    } catch {
      // Hermes gateway also uses newline-delimited JSON-RPC frames over WebSocket
      for (const line of trimmed.split('\n')) {
        const chunk = line.trim();
        if (!chunk) continue;
        try {
          const parsed = JSON.parse(chunk);
          if (Array.isArray(parsed)) frames.push(...parsed);
          else frames.push(parsed);
        } catch {
          // ignore malformed partial frame
        }
      }
    }

    for (const m of frames) {
      if (!m || typeof m !== 'object') continue;

      // JSON-RPC reply
      if (m.id !== undefined && m.method === undefined) {
        const lookupId = typeof m.id === 'number' ? m.id : Number(m.id);
        const p = this.pending.get(lookupId);
        if (!p) continue;
        clearTimeout(p.timer);
        this.pending.delete(lookupId);
        if (m.error) {
          const detail =
            m.error.data && typeof m.error.data === 'object'
              ? (m.error.data.detail ?? m.error.data.message ?? JSON.stringify(m.error.data))
              : typeof m.error.data === 'string'
                ? m.error.data
                : '';
          const baseMsg = String(m.error.message || `RPC error ${m.error.code ?? ''}`);
          const fullMsg = detail && !baseMsg.includes(String(detail)) ? `${baseMsg}: ${detail}` : baseMsg;
          const err = new Error(fullMsg) as Error & {
            code?: number;
            data?: unknown;
          };
          if (typeof m.error.code === 'number') err.code = m.error.code;
          if (m.error.data !== undefined) err.data = m.error.data;
          p.reject(err);
        } else {
          p.resolve(m.result);
        }
        continue;
      }

      const params = (m.params ?? {}) as Record<string, any>;
      const explicitSid: string | undefined = params.session_id ?? params.payload?.session_id;
      if (explicitSid) {
        this.activeSessionId = explicitSid;
      }
      const sid: string | undefined = explicitSid ?? this.activeSessionId ?? undefined;
      if (sid && typeof params.execution_generation === 'number') {
        this.generations.set(sid, params.execution_generation);
      }
      if (sid && typeof params.payload?.execution_generation === 'number') {
        this.generations.set(sid, params.payload.execution_generation);
      }
      const seq = typeof params.seq === 'number' ? params.seq : typeof params.payload?.seq === 'number' ? params.payload.seq : undefined;
      if (sid && seq !== undefined) {
        this.latestSeqBySession.set(sid, seq);
      }

      // Server-pushed domain event
      if (m.method === 'event') {
        const type: string | undefined = params.type;
        if (!type) continue;
        if (type === 'gateway.ready') {
          if (typeof params.payload?.replay_epoch === 'string') {
            this.replayEpoch = params.payload.replay_epoch;
          }
          if (params.payload?.session_authority === true) {
            this.sessionAuthority = true;
          }
        }
        this.emit({
          type,
          payload: params.payload ?? {},
          session_id: sid,
          profile: params.profile ?? this.profile,
          seq,
        });
        continue;
      }

      // Server -> client JSON-RPC request (approval.request, clarify.request, etc.)
      if (typeof m.id === 'number' || typeof m.id === 'string') {
        let settled = false;
        const reply = (body: Record<string, unknown>) => {
          if (settled) return;
          settled = true;
          try {
            this.ws?.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...body }));
          } catch {
            // socket gone
          }
        };
        this.emit({
          type: m.method,
          payload: { ...params, request_id: params.request_id ?? params.prompt_id ?? String(m.id) },
          session_id: sid,
          profile: params.profile ?? this.profile,
          respond: (result) => reply({ result }),
          reject: (message) => reply({ error: { code: 4001, message } }),
        });
      }
    }
  }

  call<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('WebSocket 未连接'));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC 超时: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.ws!.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }

  async when<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<T> {
    if (this.state !== 'open' || this.ws?.readyState !== WebSocket.OPEN) {
      await this.connect();
    }
    for (let i = 0; i < 60; i++) {
      if (this.state === 'open' && this.ws?.readyState === WebSocket.OPEN) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    return this.call<T>(method, params, timeoutMs);
  }

  close() {
    this.closedByUser = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.setState('idle');
  }
}

/**
 * Multi-profile WebSocket pool so switching across `default`, `agy`, `ops`, `frontend`, etc.
 * never collides with actor.profile_id binding at handshake time.
 */
class GatewaySocketPool {
  private sockets = new Map<string, ProfileGatewaySocket>();
  private eventListeners = new Set<EventListener>();
  private stateListeners = new Set<StateListener>();
  private getConn: () => Connection | null = () => null;

  configure(getter: () => Connection | null) {
    this.getConn = getter;
  }

  onEvent(fn: EventListener): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  onState(fn: StateListener): () => void {
    this.stateListeners.add(fn);
    this.sockets.forEach((sock, prof) => fn(sock.state, prof));
    return () => this.stateListeners.delete(fn);
  }

  getSocket(profile = 'default'): ProfileGatewaySocket {
    const key = profile || 'default';
    let sock = this.sockets.get(key);
    if (!sock) {
      sock = new ProfileGatewaySocket(this.getConn, key);
      sock.onEvent((evt) => this.eventListeners.forEach((fn) => fn(evt)));
      sock.onState((s, prof) => this.stateListeners.forEach((fn) => fn(s, prof)));
      this.sockets.set(key, sock);
    }
    return sock;
  }

  async ensureConnected(profile = 'default'): Promise<ProfileGatewaySocket> {
    const sock = this.getSocket(profile);
    await sock.connect();
    return sock;
  }

  closeAll() {
    this.sockets.forEach((s) => s.close());
    this.sockets.clear();
  }

  /** Wake & verify all active profile sockets after Android resume or network reconnect. */
  wakeAll() {
    if (!this.getConn()) return;
    if (this.sockets.size === 0) {
      void this.ensureConnected('default');
      return;
    }
    this.sockets.forEach((s) => s.wake());
  }

  // ---- High-level RPC wrappers --------------------------------------------

  private profFields(profile = 'default'): Record<string, string> {
    return profile && profile !== 'default' ? { profile } : {};
  }

  /**
   * Hermes v0.23.4 checks `session_id in connection.subscriptions` on every session-scoped verb
   * (prompt.submit, image.attach_bytes, file.attach, session.interrupt, etc.). If a socket just
   * reconnected or switched sessions before resume settled, transparently re-subscribe once and retry.
   */
  private async withSubscriptionRetry<T>(
    sessionId: string,
    profile: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      const msg = String((err as Error).message || '');
      if (msg.includes('permission_denied') && sessionId) {
        await this.resumeSession(sessionId, profile, true);
        return await fn();
      }
      throw err;
    }
  }

  async createSession(profile = 'default', opts: { title?: string; cwd?: string } = {}) {
    const sock = this.getSocket(profile);
    const prof = this.profFields(profile);
    const primaryParams: Record<string, unknown> = {
      source: 'gui',
      ...prof,
      ...(opts.title ? { title: opts.title } : {}),
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
    };
    let created: SessionSnapshot;
    try {
      created = await sock.when<SessionSnapshot>('session.create', primaryParams);
    } catch (err) {
      if (String((err as Error).message).includes('invalid_params')) {
        try {
          created = await sock.when<SessionSnapshot>('session.create', { source: 'tui', ...prof });
        } catch {
          created = await sock.when<SessionSnapshot>('session.create', { ...prof });
        }
      } else {
        throw err;
      }
    }
    const sid = created.session_id || created.id || created.stored_session_id || null;
    if (sid) {
      sock.activeSessionId = sid;
      if (typeof created.execution_generation === 'number') {
        sock.generations.set(sid, created.execution_generation);
      }
    }
    return created;
  }

  async resumeSession(sessionId: string, profile = 'default', omitMessages = false) {
    const sock = this.getSocket(profile);
    sock.activeSessionId = sessionId;
    const snap = await sock.when<SessionSnapshot>('session.resume', {
      session_id: sessionId,
      omit_messages: omitMessages,
      ...this.profFields(profile),
    });
    if (typeof snap?.execution_generation === 'number') {
      sock.generations.set(sessionId, snap.execution_generation);
    }
    return snap;
  }

  getSessionStats(sessionId: string, profile = 'default') {
    return this.getSocket(profile).when<Record<string, any>>('session.stats', {
      session_id: sessionId,
      ...this.profFields(profile),
    });
  }

  async submitPrompt(
    sessionId: string,
    text: string,
    profile = 'default',
    attachments?: Array<{ path: string; mime: string }>,
  ) {
    const sock = this.getSocket(profile);
    sock.activeSessionId = sessionId;
    const prof = this.profFields(profile);
    const cleanAttachments =
      attachments && attachments.length > 0
        ? attachments.map((a) => ({ path: a.path, mime: a.mime }))
        : undefined;
    // Canonical gateway (v0.23.4 host-scoped socket) routes non-default profiles via `params.profile`
    // (stripped automatically for _PROFILE_IMPLICIT verbs), REQUIRES `submission_id`, and takes
    // staged images via `attachments: [{ path, mime }]`.
    // Legacy tui_gateway forbids `submission_id` (and possibly `profile`/`attachments`).
    const sendCanonical = () =>
      sock.when<{ admission_id?: string; status?: string }>(
        'prompt.submit',
        {
          session_id: sessionId,
          text,
          submission_id: uuid(),
          ...(cleanAttachments ? { attachments: cleanAttachments } : {}),
          ...prof,
        },
        60_000,
      );

    try {
      return await this.withSubscriptionRetry(sessionId, profile, sendCanonical);
    } catch (err) {
      const msg = String((err as Error).message || '');
      if (msg.includes('submission_id') || msg.includes('Extra inputs')) {
        return sock.when<{ admission_id?: string; status?: string }>(
          'prompt.submit',
          { session_id: sessionId, text },
          60_000,
        );
      }
      throw err;
    }
  }

  async interruptSession(sessionId: string, profile = 'default') {
    const sock = this.getSocket(profile);
    const resolveGeneration = async () => {
      let generation = sock.generations.get(sessionId);
      if (generation === undefined) {
        try {
          const snap = await this.resumeSession(sessionId, profile, true);
          if (typeof snap?.execution_generation === 'number') {
            generation = snap.execution_generation;
          }
        } catch {
          // fallback to fence query below
        }
      }
      if (generation === undefined) {
        const fence = await this.fetchMutationFence(sessionId, profile).catch(() => ({ rev: 0, gen: 0 }));
        generation = fence.gen ?? 0;
      }
      return generation;
    };
    return this.withSubscriptionRetry(sessionId, profile, async () => {
      const generation = await resolveGeneration();
      return sock.when('session.interrupt', {
        session_id: sessionId,
        execution_generation: generation,
        ...this.profFields(profile),
      });
    });
  }

  /**
   * Inject a mid-turn steering instruction into a running session without aborting the turn.
   */
  async steerSession(sessionId: string, text: string, profile = 'default') {
    const sock = this.getSocket(profile);
    const prof = this.profFields(profile);
    return this.withSubscriptionRetry(sessionId, profile, async () => {
      const generation = sock.generations.get(sessionId);
      try {
        return await sock.when<{ status?: string; text?: string }>('session.steer', {
          session_id: sessionId,
          text,
          ...(typeof generation === 'number' ? { execution_generation: generation } : {}),
          ...prof,
        });
      } catch (err) {
        const msg = String((err as Error).message || '');
        if (msg.includes('Extra inputs') || msg.includes('execution_generation')) {
          return sock.when<{ status?: string; text?: string }>('session.steer', {
            session_id: sessionId,
            text,
            ...prof,
          });
        }
        throw err;
      }
    });
  }

  /**
   * Redirect a running session immediately to a new prompt (interrupt + pivot in one atomic RPC).
   */
  async redirectSession(sessionId: string, text: string, profile = 'default') {
    const sock = this.getSocket(profile);
    const prof = this.profFields(profile);
    return this.withSubscriptionRetry(sessionId, profile, async () => {
      const generation = sock.generations.get(sessionId);
      try {
        return await sock.when<{ status?: string; text?: string }>('session.redirect', {
          session_id: sessionId,
          text,
          ...(typeof generation === 'number' ? { execution_generation: generation } : {}),
          ...prof,
        });
      } catch (err) {
        const msg = String((err as Error).message || '');
        if (msg.includes('Extra inputs') || msg.includes('execution_generation')) {
          return sock.when<{ status?: string; text?: string }>('session.redirect', {
            session_id: sessionId,
            text,
            ...prof,
          });
        }
        throw err;
      }
    });
  }

  private async fetchMutationFence(sessionId: string, profile = 'default') {
    let rev = 0;
    let gen: number | undefined;
    try {
      const snap = await apiGet<{
        runtime_revision?: number;
        revision?: number;
        runtime_generation?: number | null;
        execution_generation?: number | null;
      }>(withProfile(`/api/sessions/${encodeURIComponent(sessionId)}/mutation-snapshot`, profile));
      rev = snap?.runtime_revision ?? snap?.revision ?? 0;
      gen =
        typeof snap?.runtime_generation === 'number'
          ? snap.runtime_generation
          : typeof snap?.execution_generation === 'number'
            ? snap.execution_generation
            : undefined;
    } catch {
      const detail = await apiGet<{
        runtime_revision?: number;
        runtime_generation?: number | null;
        execution_generation?: number | null;
      }>(withProfile(`/api/sessions/${encodeURIComponent(sessionId)}`, profile));
      rev = detail?.runtime_revision ?? 0;
      gen =
        typeof detail?.runtime_generation === 'number'
          ? detail.runtime_generation
          : typeof detail?.execution_generation === 'number'
            ? detail.execution_generation
            : undefined;
    }
    return { rev, gen };
  }

  async mutateSession(
    sessionId: string,
    operation: string,
    payload: Record<string, unknown>,
    profile = 'default',
  ) {
    const sock = this.getSocket(profile);
    if (operation === 'branch') {
      return sock.when('session.branch_stored', {
        session_id: sessionId,
        ...this.profFields(profile),
        ...payload,
      });
    }

    // Hermes v0.23.4 session metadata updates (rename/pin/archive/hidden) use fenced PATCH /api/sessions/{id}
    const { rev, gen } = await this.fetchMutationFence(sessionId, profile);
    const body: Record<string, unknown> = {
      request_id: uuid(),
      expected_revision: rev,
      ...(typeof gen === 'number' && MUTATION_NEEDS_GENERATION.has(operation) ? { expected_generation: gen } : {}),
      ...payload,
    };
    return apiPatch(withProfile(`/api/sessions/${encodeURIComponent(sessionId)}`, profile), body);
  }

  async deleteSession(sessionId: string, profile = 'default') {
    const sock = this.getSocket(profile);
    // Close active live session on WS first if currently open so DELETE never hits active-session conflict
    if (sock.activeSessionId === sessionId) {
      await sock.when('session.close', { session_id: sessionId, ...this.profFields(profile) }).catch(() => undefined);
      sock.activeSessionId = null;
    }
    const { rev, gen } = await this.fetchMutationFence(sessionId, profile);
    const qs = new URLSearchParams({
      request_id: uuid(),
      expected_revision: String(rev),
      ...(typeof gen === 'number' ? { expected_generation: String(gen) } : {}),
    });
    return apiDel(withProfile(`/api/sessions/${encodeURIComponent(sessionId)}?${qs.toString()}`, profile));
  }

  respondApproval(
    sessionId: string,
    choice: 'once' | 'session' | 'always' | 'deny',
    requestId?: string,
    profile = 'default',
    reason?: string,
  ) {
    return this.getSocket(profile).when<{ resolved?: number }>('approval.respond', {
      session_id: sessionId,
      choice,
      ...this.profFields(profile),
      ...(requestId ? { request_id: requestId } : {}),
      ...(reason ? { reason } : {}),
    });
  }

  attachImageBytes(sessionId: string, contentBase64: string, filename: string, profile = 'default') {
    const sock = this.getSocket(profile);
    sock.activeSessionId = sessionId;
    return this.withSubscriptionRetry(sessionId, profile, () =>
      sock.when<{
        attached?: boolean;
        path?: string;
        mime?: string;
        name?: string;
        count?: number;
        bytes?: number;
        text?: string;
      }>(
        'image.attach_bytes',
        {
          session_id: sessionId,
          content_base64: contentBase64,
          filename,
          ...this.profFields(profile),
        },
        60_000,
      ),
    );
  }

  detachImage(sessionId: string, path: string, profile = 'default') {
    return this.withSubscriptionRetry(sessionId, profile, () =>
      this.getSocket(profile).when('image.detach', {
        session_id: sessionId,
        path,
        ...this.profFields(profile),
      }),
    );
  }

  attachFile(sessionId: string, dataUrl: string, name: string, profile = 'default') {
    const sock = this.getSocket(profile);
    sock.activeSessionId = sessionId;
    return this.withSubscriptionRetry(sessionId, profile, () =>
      sock.when<{ attached?: boolean; name?: string; path?: string; ref_text?: string }>(
        'file.attach',
        {
          session_id: sessionId,
          data_url: dataUrl,
          name,
          ...this.profFields(profile),
        },
        60_000,
      ),
    );
  }

  completeSlash(prefix: string, sessionId?: string, profile = 'default') {
    return this.getSocket(profile).when<{ items?: SlashCommandItem[]; commands?: SlashCommandItem[] }>(
      'complete.slash',
      {
        prefix,
        ...(sessionId ? { session_id: sessionId } : {}),
        ...this.profFields(profile),
      },
    );
  }

  completePath(prefix: string, sessionId?: string, profile = 'default') {
    return this.getSocket(profile).when<{ items?: Array<string | { path: string; label?: string }> }>(
      'complete.path',
      {
        prefix,
        ...(sessionId ? { session_id: sessionId } : {}),
        ...this.profFields(profile),
      },
    );
  }

  commandsCatalog(profile = 'default') {
    return this.getSocket(profile).when<{ commands?: SlashCommandItem[] }>('commands.catalog', {
      ...this.profFields(profile),
    });
  }

  dispatchCommand(sessionId: string, command: string, profile = 'default') {
    return this.withSubscriptionRetry(sessionId, profile, () =>
      this.getSocket(profile).when('command.dispatch', {
        session_id: sessionId,
        command,
        ...this.profFields(profile),
      }),
    );
  }

  setSessionControl(sessionId: string, patch: Record<string, unknown>, profile = 'default') {
    return this.withSubscriptionRetry(sessionId, profile, () =>
      this.getSocket(profile).when('session.control', {
        session_id: sessionId,
        ...this.profFields(profile),
        ...patch,
      }),
    );
  }

  // ---- Group Chats RPCs ---------------------------------------------------

  listGroups(profile = 'default') {
    return this.getSocket(profile).when<{ groups?: GroupRoomSummary[]; rooms?: GroupRoomSummary[] } | GroupRoomSummary[]>(
      'groups.list',
      { limit: 100 },
    );
  }

  getGroupCapabilities(profile = 'default') {
    return this.getSocket(profile).when<{ seatable_profiles?: string[]; features?: string[] }>(
      'groups.capabilities',
      {},
    );
  }

  createGroup(
    params: {
      name: string;
      members: Array<{ profile: string; handle?: string; display_name?: string }>;
      room_id?: string;
    },
    profile = 'default',
  ) {
    return this.getSocket(profile).when<{ room?: GroupRoomSummary; room_id?: string; id?: string }>(
      'groups.create',
      params,
    );
  }

  getGroupState(roomId: string, profile = 'default') {
    return this.getSocket(profile).when<{
      room?: GroupRoomSummary & { members?: any[] };
      context?: Record<string, any>;
      driver_status?: Record<string, any>;
    }>('groups.state', { room_id: roomId });
  }

  getGroupLog(roomId: string, limit = 100, sinceSeq = 0, profile = 'default') {
    return this.getSocket(profile).when<{
      events?: GroupRoomMessage[];
      messages?: GroupRoomMessage[];
      has_more?: boolean;
      cursor?: number;
      latest_seq?: number;
    }>('groups.log', {
      room_id: roomId,
      since_seq: sinceSeq,
      limit,
    });
  }

  async getGroupLogAll(roomId: string, profile = 'default', maxPages = 10): Promise<GroupRoomMessage[]> {
    const all: GroupRoomMessage[] = [];
    let cursor = 0;
    for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
      const page = await this.getGroupLog(roomId, 100, cursor, profile);
      const batch = Array.isArray(page?.events)
        ? page.events
        : Array.isArray(page?.messages)
          ? page.messages
          : [];
      if (batch.length > 0) {
        all.push(...batch);
        const lastSeq = Number((batch[batch.length - 1] as any)?.seq ?? 0);
        if (lastSeq > cursor) {
          cursor = lastSeq;
        } else {
          break;
        }
      }
      if (!page?.has_more || batch.length === 0) break;
    }
    return all;
  }

  stopGroup(roomId: string, profile = 'default') {
    return this.getSocket(profile).when('groups.stop', {
      room_id: roomId,
      cancel_id: uuid(),
    });
  }

  uploadGroupAttachment(
    params: {
      room_id: string;
      upload_id: string;
      kind: 'image' | 'pdf' | 'file';
      name: string;
      mime: string;
      data_base64: string;
    },
    profile = 'default',
  ) {
    return this.getSocket(profile).when<{
      attachment_id: string;
      kind: 'image' | 'pdf' | 'file';
      name: string;
      size: number;
      mime: string;
    }>('groups.attachment.upload', params, 60_000);
  }

  downloadGroupAttachment(roomId: string, attachmentId: string, eventId: string, profile = 'default') {
    return this.getSocket(profile).when<{
      attachment_id: string;
      kind: 'image' | 'pdf' | 'file';
      name: string;
      size: number;
      mime: string;
      data_base64: string;
    }>(
      'groups.attachment.download',
      {
        room_id: roomId,
        attachment_id: attachmentId,
        event_id: eventId,
      },
      60_000,
    );
  }

  sendGroupMessage(
    params: {
      room_id: string;
      event_id: string;
      payload: {
        thread_id: string;
        text: string;
        attachments?: Array<{
          attachment_id: string;
          kind: 'image' | 'pdf' | 'file';
          name: string;
          size: number;
          mime: string;
        }>;
      };
    },
    profile = 'default',
  ) {
    return this.getSocket(profile).when<{
      accepted?: boolean;
      client_event_id?: string;
      driver_started?: boolean;
      event?: Record<string, any>;
    }>('groups.send', params, 45_000);
  }

  // ---- Hermes v1.0.0 RPC Extensions ----------------------------------------

  listInbox(profile = 'default', limit = 50) {
    return this.getSocket(profile).when<{
      items: Array<{
        session_id: string;
        job_id: string;
        job_name: string;
        delivered_at: number;
        preview: string;
        unread: boolean;
        running: boolean;
      }>;
      unread_count: number;
    }>('inbox.list', {
      limit,
      ...this.profFields(profile),
    });
  }

  markInboxRead(sessionId: string, read = true, profile = 'default') {
    return this.getSocket(profile).when<{ session_id: string; unread: boolean }>('inbox.read', {
      session_id: sessionId,
      read,
      ...this.profFields(profile),
    });
  }

  getSessionWorktrees(sessionId: string, profile = 'default') {
    return this.getSocket(profile).when<{
      worktrees: Array<{
        path: string;
        branch: string | null;
        repo: string;
        subagent_id: string | null;
        goal: string | null;
      }>;
    }>('session.worktrees', {
      session_id: sessionId,
      ...this.profFields(profile),
    });
  }

  getSessionContextBreakdown(sessionId: string, profile = 'default') {
    return this.getSocket(profile).when<{
      context_max?: number;
      context_percent?: number;
      context_used?: number;
      prompt_cache?: {
        guaranteed_until?: number | null;
        estimated_until?: number | null;
        tier?: string | null;
        confidence?: string;
        reason?: string;
        warming_off?: boolean;
        tier_pending?: boolean;
      } | null;
    }>('session.context_breakdown', {
      session_id: sessionId,
      ...this.profFields(profile),
    });
  }

  listBotDeliveries(profile = 'default') {
    return this.getSocket(profile).when<{
      sender: string;
      deliveries: Array<{
        delivery_id: string;
        target: string;
        target_handle: string;
        state: 'queued' | 'claimed' | 'working' | 'waiting_on_you' | 'failed';
        since: number;
        preview: string;
        waiting_on?: string | null;
        reason?: string | null;
        error?: string | null;
      }>;
    }>('bot_delivery.list', {
      ...this.profFields(profile),
    });
  }

  updateGroupMembers(
    params: {
      room_id: string;
      event_id: string;
      expected_revision: number;
      members: Array<{ member_id?: string; profile?: string; handle?: string; display_name?: string }>;
    },
    profile = 'default',
  ) {
    return this.getSocket(profile).when<{ room: GroupRoomSummary }>('groups.members.update', params);
  }

  getMcpRuntimeStatus(profile = 'default') {
    return this.getSocket(profile).when<{
      servers?: Array<{
        name: string;
        status?: string;
        tool_count?: number;
        tools?: string[];
        error?: string | null;
        enabled?: boolean;
      }>;
    }>('mcp.servers.status', {
      ...this.profFields(profile),
    });
  }

  call<T = unknown>(method: string, params: Record<string, unknown> = {}, profile = 'default') {
    return this.getSocket(profile).when<T>(method, params);
  }
}

export const wsPool = new GatewaySocketPool();

if (typeof window !== 'undefined') {
  const wake = () => wsPool.wakeAll();
  window.addEventListener('online', wake);
  window.addEventListener('hermes:app-resume', wake);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) wake();
  });
}
