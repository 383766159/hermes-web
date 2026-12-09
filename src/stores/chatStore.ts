import { create } from 'zustand';
import type {
  ApprovalRequest,
  LiveStreamingTurn,
  LiveTodoItem,
  SessionMessage,
  ToolCallTrace,
  TurnProcessPart,
} from '@/types/gateway';
import { wsPool, type GatewayEvent, type WsState } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { uuid } from '@/lib/format';
import { useUiStore } from '@/stores/uiStore';
import { toast } from 'sonner';

export interface PluginCardItem {
  id: string;
  pluginId: string;
  cardId: string;
  text: string;
  directive?: Record<string, any> | null;
  receivedAt: number;
}

export interface SessionContextUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  reasoningTokens: number;
  contextTokens: number;
  contextLimit: number;
  contextEstimated?: boolean;
  compressions?: number;
  cacheHitPct?: number;
  /** Hermes 1.0.0 Prompt Cache warm deadline (epoch seconds; <= now means cold) */
  cacheWarmUntil?: number | null;
}

/**
 * Extracts authoritative usage counters from Hermes `session.usage` / `session.stats` / `message.complete`.
 * Crucially keeps session-cumulative billing tokens (`input_tokens` / `output_tokens` / `total_tokens`)
 * strictly separate from live single-window `context_tokens` (`context_used` / `last_prompt_tokens`).
 */
export function extractSessionUsagePatch(raw: Record<string, any> | null | undefined): Partial<SessionContextUsage> {
  if (!raw || typeof raw !== 'object') return {};
  const nested = raw.usage && typeof raw.usage === 'object' ? (raw.usage as Record<string, any>) : undefined;
  const patch: Partial<SessionContextUsage> = {};

  const input = raw.input_tokens ?? nested?.input_tokens;
  if (typeof input === 'number' && Number.isFinite(input)) patch.inputTokens = input;

  const output = raw.output_tokens ?? nested?.output_tokens ?? raw.completion_tokens;
  if (typeof output === 'number' && Number.isFinite(output)) patch.outputTokens = output;

  const cacheRead = raw.cache_read_tokens ?? nested?.cache_read_tokens;
  if (typeof cacheRead === 'number' && Number.isFinite(cacheRead)) patch.cacheReadTokens = cacheRead;

  const reasoning = raw.reasoning_tokens ?? nested?.reasoning_tokens;
  if (typeof reasoning === 'number' && Number.isFinite(reasoning)) patch.reasoningTokens = reasoning;

  // Authoritative single-request context occupancy ONLY (never fallback to cumulative total_tokens!)
  const ctxUsed =
    (typeof raw.context_tokens === 'number' && raw.context_tokens > 0 ? raw.context_tokens : undefined) ??
    (typeof nested?.context_used === 'number' && nested.context_used > 0 ? nested.context_used : undefined) ??
    (typeof nested?.context_tokens === 'number' && nested.context_tokens > 0 ? nested.context_tokens : undefined) ??
    (typeof raw.last_prompt_tokens === 'number' && raw.last_prompt_tokens > 0 ? raw.last_prompt_tokens : undefined);
  if (ctxUsed !== undefined) patch.contextTokens = ctxUsed;

  const ctxMax =
    raw.context_length ??
    raw.context_limit ??
    nested?.context_max ??
    nested?.context_length ??
    nested?.context_limit;
  if (typeof ctxMax === 'number' && ctxMax > 0) patch.contextLimit = ctxMax;

  if (typeof nested?.context_estimated === 'boolean') {
    patch.contextEstimated = nested.context_estimated;
  } else if (typeof raw.context_source === 'string') {
    patch.contextEstimated = raw.context_source !== 'provider_usage';
  }

  const compressions = raw.compression_count ?? nested?.compressions;
  if (typeof compressions === 'number' && compressions >= 0) patch.compressions = compressions;

  const hitPct = nested?.cache_hit_pct ?? raw.cache_hit_pct;
  if (typeof hitPct === 'number' && hitPct >= 0) patch.cacheHitPct = hitPct;

  const warmUntil =
    raw.prompt_cache_warm_until ??
    raw.cache_warm_until ??
    nested?.prompt_cache_warm_until ??
    nested?.cache_warm_until ??
    raw.prompt_cache?.guaranteed_until ??
    raw.prompt_cache?.estimated_until;
  if (typeof warmUntil === 'number' && Number.isFinite(warmUntil)) {
    patch.cacheWarmUntil = warmUntil;
  }

  return patch;
}

interface ChatRealtimeState {
  wsStates: Record<string, WsState>;
  /** Active streaming turns indexed by sessionId */
  liveTurns: Record<string, LiveStreamingTurn>;
  /** Optimistic user messages appended before server history refreshes */
  optimisticMessages: Record<string, SessionMessage[]>;
  /** Pending tool/access approvals */
  approvals: ApprovalRequest[];
  /** Real-time context usage per session */
  sessionUsage: Record<string, SessionContextUsage>;
  /** Sub-agent activity logs per session */
  subagents: Record<string, Array<{ id: string; name: string; status: string; detail?: string; updatedAt: number }>>;
  /** Hermes 1.0.0 plugin cards pushed into sessions */
  pluginCards: Record<string, PluginCardItem[]>;
  /** Profiles that completed a reply in the background while user was viewing another Bot/view */
  unreadProfiles: Record<string, boolean>;

  addOptimisticUserMessage: (sessionId: string, text: string, images?: string[]) => string;
  removeOptimisticMessage: (sessionId: string, optId: string) => void;
  clearOptimisticMessages: (sessionId: string) => void;
  beginStreamingTurn: (sessionId: string) => void;
  setSessionUsage: (sessionId: string, usage: Partial<SessionContextUsage>) => void;
  resolveApproval: (requestId: string, choice: 'once' | 'session' | 'always' | 'deny', profile?: string) => Promise<void>;
  dismissLiveTurn: (sessionId: string) => void;
  dismissPluginCard: (sessionId: string, cardId: string) => void;
  markProfileUnread: (profile: string) => void;
  clearProfileUnread: (profile: string) => void;
}

function createLiveTurn(sessionId: string, overrides: Partial<LiveStreamingTurn> = {}): LiveStreamingTurn {
  return {
    turnId: uuid(),
    sessionId,
    text: '',
    reasoning: '',
    stepReasoning: '',
    interimSegments: [],
    timeline: [],
    statusLogs: [],
    todos: [],
    status: 'streaming',
    tools: [],
    startedAt: Date.now(),
    ...overrides,
  };
}

function appendTimelineProgress(timeline: TurnProcessPart[], rawText: string): TurnProcessPart[] {
  const text = rawText.trim();
  if (!text) return timeline;
  // Deduplicate when gateway sends both delta(text:null) and message.interim for the same commentary
  for (let i = timeline.length - 1; i >= 0; i -= 1) {
    const part = timeline[i];
    if (part.kind === 'progress') {
      if (part.text === text) return timeline;
      break;
    }
    if (part.kind === 'activity' && part.tools.length > 0) break;
  }
  return [...timeline, { kind: 'progress', id: uuid(), text, ts: Date.now() }];
}

function upsertTimelineTool(
  timeline: TurnProcessPart[],
  tool: ToolCallTrace,
  stepReasoning?: string,
  upgradeGeneratingName?: string,
): TurnProcessPart[] {
  const next = timeline.map((p) => (p.kind === 'activity' ? { ...p, tools: [...p.tools] } : p));

  // 1) Update exact callId in place across any activity group
  for (const part of next) {
    if (part.kind !== 'activity') continue;
    const idx = part.tools.findIndex((t) => t.callId === tool.callId);
    if (idx !== -1) {
      part.tools[idx] = { ...part.tools[idx], ...tool };
      return next;
    }
  }

  // 2) Upgrade matching `generating` placeholder in place
  if (upgradeGeneratingName) {
    for (let i = next.length - 1; i >= 0; i -= 1) {
      const part = next[i];
      if (part.kind !== 'activity') continue;
      const idx = part.tools.findIndex((t) => t.status === 'generating' && t.name === upgradeGeneratingName);
      if (idx !== -1) {
        part.tools[idx] = { ...part.tools[idx], ...tool };
        return next;
      }
    }
  }

  // 3) Append to trailing activity group, or start a fresh group after any progress text
  const cleanReas = stepReasoning?.trim() || undefined;
  const last = next[next.length - 1];
  if (last && last.kind === 'activity') {
    last.tools.push(tool);
    if (cleanReas && (!last.reasoning || !last.reasoning.includes(cleanReas))) {
      last.reasoning = last.reasoning ? `${last.reasoning}\n\n${cleanReas}` : cleanReas;
    }
    return next;
  }
  next.push({
    kind: 'activity',
    id: uuid(),
    tools: [tool],
    reasoning: cleanReas,
  });
  return next;
}

function patchTimelineTool(
  timeline: TurnProcessPart[],
  callId: string,
  fallbackName: string,
  updater: (t: ToolCallTrace) => ToolCallTrace,
): { timeline: TurnProcessPart[]; matched: boolean } {
  let matched = false;
  const next = timeline.map((p) => (p.kind === 'activity' ? { ...p, tools: [...p.tools] } : p));

  // Exact callId pass
  if (callId) {
    for (const part of next) {
      if (part.kind !== 'activity') continue;
      const idx = part.tools.findIndex((t) => t.callId === callId);
      if (idx !== -1) {
        part.tools[idx] = updater(part.tools[idx]);
        matched = true;
        return { timeline: next, matched };
      }
    }
  }

  // Fallback: newest active tool matching name (or any active tool)
  for (let i = next.length - 1; i >= 0; i -= 1) {
    const part = next[i];
    if (part.kind !== 'activity') continue;
    const idx = fallbackName
      ? part.tools.findIndex((t) => (t.status === 'running' || t.status === 'generating') && t.name === fallbackName)
      : part.tools.findIndex((t) => t.status === 'running' || t.status === 'generating');
    if (idx !== -1) {
      part.tools[idx] = updater(part.tools[idx]);
      matched = true;
      return { timeline: next, matched };
    }
  }

  return { timeline, matched };
}

function normalizeLiveTodos(raw: unknown): LiveTodoItem[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .map((item: any, idx: number): LiveTodoItem | null => {
      if (typeof item === 'string') {
        const c = item.trim();
        return c ? { id: String(idx), content: c, status: 'pending' } : null;
      }
      if (!item || typeof item !== 'object') return null;
      const content = String(item.content ?? item.text ?? item.title ?? item.description ?? '').trim();
      if (!content) return null;
      const status = String(
        item.status ?? (item.completed || item.done ? 'completed' : item.in_progress ? 'in_progress' : 'pending'),
      ).toLowerCase();
      return { id: item.id !== undefined ? String(item.id) : String(idx), content, status };
    })
    .filter((x): x is LiveTodoItem => x !== null);
}

// High-frequency delta accumulator flushed at most once per animation frame (60fps smooth!)
const deltaBuffer = new Map<string, { text: string; reasoning: string }>();
let rafScheduled = false;

function flushSidDeltaNow(sid: string): { text: string; reasoning: string } {
  const pending = deltaBuffer.get(sid);
  deltaBuffer.delete(sid);
  return pending ?? { text: '', reasoning: '' };
}

function scheduleDeltaFlush() {
  if (rafScheduled) return;
  rafScheduled = true;
  requestAnimationFrame(() => {
    rafScheduled = false;
    if (deltaBuffer.size === 0) return;
    const entries = Array.from(deltaBuffer.entries());
    deltaBuffer.clear();

    useChatStore.setState((state) => {
      const nextTurns = { ...state.liveTurns };
      for (const [sid, chunk] of entries) {
        const cur = nextTurns[sid] ?? createLiveTurn(sid);
        nextTurns[sid] = {
          ...cur,
          status: 'streaming',
          text: cur.text + chunk.text,
          reasoning: cur.reasoning + chunk.reasoning,
          stepReasoning: cur.stepReasoning + chunk.reasoning,
        };
      }
      return { liveTurns: nextTurns };
    });
  });
}

export const useChatStore = create<ChatRealtimeState>((set, get) => ({
  wsStates: { default: 'idle' },
  liveTurns: {},
  optimisticMessages: {},
  approvals: [],
  sessionUsage: {},
  subagents: {},
  pluginCards: {},
  unreadProfiles: {},

  dismissPluginCard: (sessionId, cardId) =>
    set((s) => {
      const list = s.pluginCards[sessionId];
      if (!list) return s;
      return {
        pluginCards: {
          ...s.pluginCards,
          [sessionId]: list.filter((c) => c.id !== cardId && c.cardId !== cardId),
        },
      };
    }),

  markProfileUnread: (profile) =>
    set((s) => ({ unreadProfiles: { ...s.unreadProfiles, [profile || 'default']: true } })),

  clearProfileUnread: (profile) =>
    set((s) => {
      const key = profile || 'default';
      if (!s.unreadProfiles[key]) return s;
      const copy = { ...s.unreadProfiles };
      delete copy[key];
      return { unreadProfiles: copy };
    }),

  addOptimisticUserMessage: (sessionId, text, images) => {
    const optId = `opt-${uuid()}`;
    const content =
      images && images.length > 0
        ? [{ type: 'text', text }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))]
        : text;
    const msg: SessionMessage = {
      id: optId,
      role: 'user',
      content,
      timestamp: Date.now(),
    };
    set((s) => ({
      optimisticMessages: {
        ...s.optimisticMessages,
        [sessionId]: [...(s.optimisticMessages[sessionId] ?? []), msg],
      },
    }));
    return optId;
  },

  removeOptimisticMessage: (sessionId, optId) =>
    set((s) => {
      const list = s.optimisticMessages[sessionId];
      if (!list) return s;
      const next = list.filter((m) => m.id !== optId);
      const copy = { ...s.optimisticMessages };
      if (next.length === 0) delete copy[sessionId];
      else copy[sessionId] = next;
      return { optimisticMessages: copy };
    }),

  clearOptimisticMessages: (sessionId) =>
    set((s) => {
      if (!s.optimisticMessages[sessionId]) return s;
      const copy = { ...s.optimisticMessages };
      delete copy[sessionId];
      return { optimisticMessages: copy };
    }),

  beginStreamingTurn: (sessionId) =>
    set((s) => {
      const existing = s.liveTurns[sessionId];
      if (existing && existing.status === 'streaming') return s;
      return {
        liveTurns: {
          ...s.liveTurns,
          [sessionId]: createLiveTurn(sessionId),
        },
      };
    }),

  setSessionUsage: (sessionId, patch) =>
    set((s) => {
      const prev = s.sessionUsage[sessionId] ?? {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        reasoningTokens: 0,
        contextTokens: 0,
        contextLimit: 0,
      };
      return {
        sessionUsage: {
          ...s.sessionUsage,
          [sessionId]: { ...prev, ...patch },
        },
      };
    }),

  resolveApproval: async (requestId, choice, profile = 'default') => {
    const target = get().approvals.find((a) => a.request_id === requestId);
    set((s) => ({ approvals: s.approvals.filter((a) => a.request_id !== requestId) }));
    try {
      if (target?.respond) {
        target.respond({ choice, approved: choice !== 'deny' });
      } else if (target?.session_id) {
        await wsPool.respondApproval(target.session_id, choice, requestId, profile);
      }
      toast.success(choice === 'deny' ? '已拒绝该操作' : '已批准执行');
    } catch (err) {
      toast.error(`审批响应失败：${(err as Error).message}`);
    }
  },

  dismissLiveTurn: (sessionId) =>
    set((s) => {
      const copy = { ...s.liveTurns };
      delete copy[sessionId];
      return { liveTurns: copy };
    }),
}));

function extractToolPreview(payload: Record<string, any>): string | undefined {
  if (typeof payload.preview === 'string' && payload.preview.trim()) return payload.preview.trim();
  if (typeof payload.context === 'string' && payload.context.trim()) return payload.context.trim();
  if (typeof payload.summary === 'string' && payload.summary.trim()) return payload.summary.trim();
  const args = payload.args ?? payload.arguments;
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const pick =
      args.command ??
      args.cmd ??
      args.url ??
      args.urls?.[0] ??
      args.query ??
      args.path ??
      args.file_path ??
      args.name ??
      args.skill_name ??
      args.code;
    if (typeof pick === 'string' && pick.trim()) {
      return pick.trim().split('\n')[0].slice(0, 90);
    }
  }
  return undefined;
}

function resolveToolId(payload: Record<string, any>): string {
  const raw = payload.tool_id ?? payload.call_id ?? payload.tool_call_id ?? payload.id;
  return raw !== undefined && raw !== null && String(raw).trim() ? String(raw) : '';
}

// ---- Subscribe to Gateway WS Pool once at module load ----------------------

wsPool.onState((wsState, profile) => {
  useChatStore.setState((s) => ({
    wsStates: { ...s.wsStates, [profile]: wsState },
  }));
});

wsPool.onEvent((evt: GatewayEvent) => {
  const sid = evt.session_id || evt.payload?.session_id;
  const payload = evt.payload ?? {};

  switch (evt.type) {
    case 'message.start': {
      if (!sid) break;
      deltaBuffer.delete(sid);
      useChatStore.setState((s) => {
        const prev = s.liveTurns[sid];
        const keepRunning = prev && prev.status === 'streaming';
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: keepRunning
              ? {
                  ...prev,
                  turnId: payload.turn_id || prev.turnId,
                  text: payload.text || prev.text,
                  status: 'streaming',
                }
              : createLiveTurn(sid, {
                  turnId: payload.turn_id || uuid(),
                  text: payload.text || '',
                }),
          },
        };
      });
      break;
    }

    case 'message.delta': {
      if (!sid) break;
      // `text: null` is Hermes gateway's explicit reply segment boundary before tool calls:
      // seal any streamed commentary into `interimSegments` so subsequent tool/reply output stays separated.
      if (payload.text === null) {
        const pending = flushSidDeltaNow(sid);
        useChatStore.setState((s) => {
          const cur = s.liveTurns[sid];
          if (!cur) return s;
          const combined = (cur.text + pending.text).trim();
          const nextReasoning = cur.reasoning + pending.reasoning;
          const nextStepReasoning = cur.stepReasoning + pending.reasoning;
          if (!combined) {
            return pending.reasoning
              ? { liveTurns: { ...s.liveTurns, [sid]: { ...cur, reasoning: nextReasoning, stepReasoning: nextStepReasoning } } }
              : s;
          }
          const lastSeg = cur.interimSegments[cur.interimSegments.length - 1];
          const nextSegments =
            lastSeg && lastSeg.text === combined
              ? cur.interimSegments
              : [...cur.interimSegments, { id: uuid(), text: combined, ts: Date.now() }];
          return {
            liveTurns: {
              ...s.liveTurns,
              [sid]: {
                ...cur,
                text: '',
                reasoning: nextReasoning,
                stepReasoning: nextStepReasoning,
                interimSegments: nextSegments,
                timeline: appendTimelineProgress(cur.timeline, combined),
              },
            },
          };
        });
        break;
      }
      const chunk = typeof payload.text === 'string' ? payload.text : '';
      if (!chunk) break;
      const cur = deltaBuffer.get(sid) ?? { text: '', reasoning: '' };
      cur.text += chunk;
      deltaBuffer.set(sid, cur);
      scheduleDeltaFlush();
      break;
    }

    case 'message.interim': {
      if (!sid) break;
      const pending = flushSidDeltaNow(sid);
      const interimText = typeof payload.text === 'string' ? payload.text.trim() : '';
      if (!interimText) break;
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid] ?? createLiveTurn(sid);
        const lastSeg = cur.interimSegments[cur.interimSegments.length - 1];
        const nextSegments =
          lastSeg && lastSeg.text === interimText
            ? cur.interimSegments
            : [...cur.interimSegments, { id: uuid(), text: interimText, ts: Date.now() }];
        const currentStreamed = (cur.text + pending.text).trim();
        const shouldClearText =
          payload.already_streamed === true || currentStreamed === interimText || interimText.startsWith(currentStreamed);
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              status: 'streaming',
              text: shouldClearText ? '' : cur.text + pending.text,
              reasoning: cur.reasoning + pending.reasoning,
              stepReasoning: cur.stepReasoning + pending.reasoning,
              interimSegments: nextSegments,
              timeline: appendTimelineProgress(cur.timeline, interimText),
            },
          },
        };
      });
      break;
    }

    case 'reasoning.delta': {
      if (!sid) break;
      const chunk = typeof payload.text === 'string' ? payload.text : typeof payload.delta === 'string' ? payload.delta : '';
      if (!chunk) break;
      const cur = deltaBuffer.get(sid) ?? { text: '', reasoning: '' };
      cur.reasoning += chunk;
      deltaBuffer.set(sid, cur);
      scheduleDeltaFlush();
      break;
    }

    case 'reasoning.available': {
      if (!sid) break;
      const pending = flushSidDeltaNow(sid);
      const block = typeof payload.text === 'string' ? payload.text.trim() : '';
      if (!block) break;
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        if (!cur || cur.status !== 'streaming') return s;
        const existing = (cur.reasoning + pending.reasoning).trim();
        const merged = existing
          ? existing.includes(block)
            ? existing
            : `${existing}\n\n${block}`
          : block;
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              text: cur.text + pending.text,
              reasoning: merged,
              stepReasoning: cur.stepReasoning
                ? cur.stepReasoning.includes(block)
                  ? cur.stepReasoning
                  : `${cur.stepReasoning}\n\n${block}`
                : block,
            },
          },
        };
      });
      break;
    }

    case 'thinking.delta': {
      if (!sid) break;
      const raw = typeof payload.text === 'string' ? payload.text : typeof payload.delta === 'string' ? payload.delta : '';
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length < 3) break;
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        // Never resurrect a completed/dismissed turn on a trailing spinner tick!
        if (!cur || cur.status !== 'streaming') return s;
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              statusText: trimmed.slice(0, 140),
            },
          },
        };
      });
      break;
    }

    case 'status.update':
    case 'agent.print':
    case 'browser.progress': {
      if (!sid) break;
      const text = String(payload.text ?? payload.message ?? payload.status ?? '').trim();
      if (!text) break;
      const kind = String(payload.kind ?? evt.type);
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        if (!cur || cur.status !== 'streaming') return s;
        const lastLog = cur.statusLogs[cur.statusLogs.length - 1];
        const nextLogs =
          lastLog && lastLog.text === text
            ? cur.statusLogs
            : [...cur.statusLogs.slice(-11), { id: uuid(), kind, text, ts: Date.now() }];
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              statusText: text.slice(0, 160),
              statusLogs: nextLogs,
            },
          },
        };
      });
      break;
    }

    case 'todo.updated': {
      if (!sid) break;
      const todos = normalizeLiveTodos(payload.todos);
      if (!todos) break;
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        if (!cur || cur.status !== 'streaming') return s;
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              todos,
            },
          },
        };
      });
      break;
    }

    case 'tool.generating': {
      if (!sid) break;
      const pending = flushSidDeltaNow(sid);
      const name = String(payload.name ?? payload.tool_name ?? 'tool');
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid] ?? createLiveTurn(sid);
        // Avoid spamming duplicate placeholders while the same tool's args are streaming
        const hasPending = cur.tools.some((t) => t.status === 'generating' && t.name === name);
        if (hasPending) return s;
        const placeholder: ToolCallTrace = {
          callId: `gen:${name}:${uuid()}`,
          name,
          status: 'generating',
          startedAt: Date.now(),
        };
        // PI-Desktop trailing-text promotion: any text emitted before a tool call becomes a progress step!
        const trailingText = (cur.text + pending.text).trim();
        let nextTimeline = trailingText ? appendTimelineProgress(cur.timeline, trailingText) : cur.timeline;
        const stepReas = (cur.stepReasoning + pending.reasoning).trim();
        nextTimeline = upsertTimelineTool(nextTimeline, placeholder, stepReas);
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              text: trailingText ? '' : cur.text + pending.text,
              reasoning: cur.reasoning + pending.reasoning,
              stepReasoning: '',
              tools: [...cur.tools, placeholder],
              timeline: nextTimeline,
            },
          },
        };
      });
      break;
    }

    case 'tool.start': {
      if (!sid) break;
      const pending = flushSidDeltaNow(sid);
      const callId = resolveToolId(payload) || uuid();
      const name = String(payload.name ?? payload.tool_name ?? 'tool');
      const preview = extractToolPreview(payload);
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid] ?? createLiveTurn(sid);
        const toolObj: ToolCallTrace = {
          callId,
          name,
          args: payload.args ?? payload.arguments ?? payload.args_text,
          preview,
          status: 'running',
          startedAt: Date.now(),
        };
        const trailingText = (cur.text + pending.text).trim();
        let nextTimeline = trailingText ? appendTimelineProgress(cur.timeline, trailingText) : cur.timeline;
        const stepReas = (cur.stepReasoning + pending.reasoning).trim();
        nextTimeline = upsertTimelineTool(nextTimeline, toolObj, stepReas, name);

        let nextTools: ToolCallTrace[];
        if (cur.tools.some((t) => t.callId === callId)) {
          nextTools = cur.tools.map((t) => (t.callId === callId ? { ...t, ...toolObj } : t));
        } else {
          const genIdx = cur.tools.findIndex((t) => t.status === 'generating' && t.name === name);
          if (genIdx !== -1) {
            nextTools = [...cur.tools];
            nextTools[genIdx] = { ...nextTools[genIdx], ...toolObj };
          } else {
            nextTools = [...cur.tools, toolObj];
          }
        }
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              text: trailingText ? '' : cur.text + pending.text,
              reasoning: cur.reasoning + pending.reasoning,
              stepReasoning: '',
              statusText: undefined,
              tools: nextTools,
              timeline: nextTimeline,
            },
          },
        };
      });
      break;
    }

    case 'tool.progress': {
      if (!sid) break;
      const callId = resolveToolId(payload);
      const percent = typeof payload.percent === 'number' && Number.isFinite(payload.percent) ? Math.round(payload.percent) : undefined;
      const progress =
        typeof payload.message === 'string'
          ? payload.message
          : typeof payload.text === 'string'
            ? payload.text
            : typeof payload.preview === 'string'
              ? payload.preview
              : percent !== undefined
                ? `${percent}%`
                : JSON.stringify(payload);
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        if (!cur) return s;
        const updater = (t: ToolCallTrace): ToolCallTrace => ({
          ...t,
          progress,
          percent: percent ?? t.percent,
          preview: t.preview || progress.slice(0, 90),
        });
        const patched = patchTimelineTool(cur.timeline, callId, '', updater);
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              tools: cur.tools.map((t) =>
                (callId && t.callId === callId) || (!callId && t.status === 'running') ? updater(t) : t,
              ),
              timeline: patched.timeline,
            },
          },
        };
      });
      break;
    }

    case 'tool.complete': {
      if (!sid) break;
      const callId = resolveToolId(payload);
      const name = String(payload.name ?? payload.tool_name ?? '');
      const durationMs = typeof payload.duration_s === 'number' ? Math.round(payload.duration_s * 1000) : undefined;
      const resultVal = payload.result_text ?? payload.result ?? payload.summary ?? payload.output;
      const summary = typeof payload.summary === 'string' && payload.summary.trim() ? payload.summary.trim() : undefined;
      const isErr = payload.ok === false || payload.is_error === true || Boolean(payload.error);
      const updatedTodos = normalizeLiveTodos(payload.todos);
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        if (!cur) return s;
        let idx = callId ? cur.tools.findIndex((t) => t.callId === callId) : -1;
        if (idx === -1 && name) {
          idx = cur.tools.findIndex((t) => (t.status === 'running' || t.status === 'generating') && t.name === name);
        }
        if (idx === -1) {
          idx = cur.tools.findIndex((t) => t.status === 'running' || t.status === 'generating');
        }
        const now = Date.now();
        const nextTools = [...cur.tools];
        const buildCompleted = (prev?: ToolCallTrace): ToolCallTrace => ({
          callId: prev?.callId || callId || uuid(),
          name: prev?.name || name || 'tool',
          args: payload.args !== undefined ? payload.args : prev?.args,
          status: isErr ? 'error' : 'complete',
          ok: !isErr,
          summary: summary ?? prev?.summary,
          preview: prev?.preview ?? summary,
          result: resultVal,
          durationMs: durationMs ?? (prev ? now - prev.startedAt : undefined),
          startedAt: prev?.startedAt ?? now - (durationMs ?? 0),
          completedAt: now,
        });

        let completedTool: ToolCallTrace | null = null;
        if (idx !== -1) {
          completedTool = buildCompleted(nextTools[idx]);
          nextTools[idx] = completedTool;
        } else if (name) {
          completedTool = buildCompleted();
          nextTools.push(completedTool);
        }

        const patched = patchTimelineTool(cur.timeline, callId, name, (prev) => buildCompleted(prev));
        const nextTimeline =
          patched.matched || !completedTool
            ? patched.timeline
            : upsertTimelineTool(cur.timeline, completedTool);

        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              tools: nextTools,
              timeline: nextTimeline,
              ...(updatedTodos ? { todos: updatedTodos } : {}),
            },
          },
        };
      });
      break;
    }

    case 'tool.output_risk': {
      if (!sid) break;
      const callId = resolveToolId(payload);
      const risk = String(payload.level ?? payload.risk ?? 'high');
      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        if (!cur) return s;
        return {
          liveTurns: {
            ...s.liveTurns,
            [sid]: {
              ...cur,
              tools: cur.tools.map((t) => (t.callId === callId ? { ...t, risk } : t)),
            },
          },
        };
      });
      break;
    }

    case 'message.complete': {
      if (!sid) break;
      // Flush any buffered text immediately before completing
      const pending = deltaBuffer.get(sid);
      deltaBuffer.delete(sid);

      useChatStore.setState((s) => {
        const cur = s.liveTurns[sid];
        const nextTurns = { ...s.liveTurns };
        if (cur) {
          const now = Date.now();
          nextTurns[sid] = {
            ...cur,
            text: payload.text || cur.text + (pending?.text ?? ''),
            reasoning: payload.reasoning || cur.reasoning + (pending?.reasoning ?? ''),
            stepReasoning: '',
            statusText: undefined,
            tools: cur.tools.map((t) =>
              t.status === 'running' || t.status === 'generating'
                ? { ...t, status: 'complete', ok: true, completedAt: now }
                : t,
            ),
            timeline: cur.timeline.map((p) =>
              p.kind === 'activity'
                ? {
                    ...p,
                    tools: p.tools.map((t) =>
                      t.status === 'running' || t.status === 'generating'
                        ? { ...t, status: 'complete', ok: true, completedAt: now }
                        : t,
                    ),
                  }
                : p,
            ),
            status: payload.status === 'interrupted' ? 'interrupted' : payload.error ? 'error' : 'completed',
            error: payload.error || undefined,
            usage: payload.usage,
          };
        }
        return { liveTurns: nextTurns };
      });

      const completeUsagePatch = extractSessionUsagePatch(payload.session_usage ?? payload.usage ?? payload);
      if (Object.keys(completeUsagePatch).length > 0) {
        useChatStore.getState().setSessionUsage(sid, completeUsagePatch);
      }

      // Mark unread blue dot if this Bot finished while the user is viewing another Bot or tab
      const completedProfile = evt.profile || 'default';
      const curActive = useUiStore.getState().activeProfile;
      const onOtherRoute =
        typeof window !== 'undefined' && !window.location.pathname.includes('/chat');
      if (completedProfile !== curActive || onOtherRoute) {
        useChatStore.getState().markProfileUnread(completedProfile);
      }

      // Refetch authoritative latest transcript BEFORE dismissing liveTurn so completed text never vanishes!
      void queryClient
        .refetchQueries({ queryKey: ['session-messages', sid] })
        .catch(() => undefined)
        .finally(() => {
          useChatStore.getState().clearOptimisticMessages(sid);
          const t = useChatStore.getState().liveTurns[sid];
          if (t && t.status !== 'streaming') {
            useChatStore.getState().dismissLiveTurn(sid);
          }
        });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      break;
    }

    case 'session.usage': {
      if (!sid) break;
      const patch = extractSessionUsagePatch(payload);
      if (Object.keys(patch).length > 0) {
        useChatStore.getState().setSessionUsage(sid, patch);
      }
      break;
    }

    case 'approval.request': {
      const reqId = String(payload.request_id ?? uuid());
      useChatStore.setState((s) => {
        if (s.approvals.some((a) => a.request_id === reqId)) return s;
        return {
          approvals: [
            ...s.approvals,
            {
              request_id: reqId,
              session_id: sid,
              kind: payload.kind,
              tool: payload.tool ?? payload.tool_name,
              tool_name: payload.tool_name ?? payload.tool,
              command: payload.command,
              description: payload.description ?? payload.summary,
              reason: payload.reason,
              risk: payload.risk ?? payload.severity,
              args: payload.args ?? payload.arguments,
              respond: evt.respond,
              reject: evt.reject,
              receivedAt: Date.now(),
            },
          ],
        };
      });
      toast.warning(`需要审批：${payload.tool_name || payload.command || '工具执行'}`, { duration: 6000 });
      break;
    }

    case 'approval.cancelled': {
      const reqId = payload.request_id;
      if (reqId) {
        useChatStore.setState((s) => ({
          approvals: s.approvals.filter((a) => a.request_id !== reqId),
        }));
      }
      break;
    }

    case 'subagent.start':
    case 'subagent.progress':
    case 'subagent.tool':
    case 'subagent.thinking':
    case 'subagent.complete': {
      if (!sid) break;
      const subId = String(payload.subagent_id ?? payload.id ?? payload.name ?? 'subagent');
      const name = String(payload.name ?? payload.role ?? subId);
      const status = evt.type === 'subagent.complete' ? 'done' : evt.type.replace('subagent.', '');
      const detail = typeof payload.message === 'string' ? payload.message : typeof payload.tool === 'string' ? payload.tool : undefined;
      useChatStore.setState((s) => {
        const list = s.subagents[sid] ?? [];
        const exists = list.some((x) => x.id === subId);
        const next = exists
          ? list.map((x) => (x.id === subId ? { ...x, status, detail, updatedAt: Date.now() } : x))
          : [...list, { id: subId, name, status, detail, updatedAt: Date.now() }];
        return { subagents: { ...s.subagents, [sid]: next } };
      });
      break;
    }

    case 'plugin.card': {
      if (!sid) break;
      const pluginId = String(payload.plugin_id ?? 'plugin');
      const cardId = String(payload.card_id ?? uuid());
      const text = String(payload.text ?? '').trim();
      if (!text) break;
      useChatStore.setState((s) => {
        const list = s.pluginCards[sid] ?? [];
        if (list.some((c) => c.cardId === cardId)) return s;
        return {
          pluginCards: {
            ...s.pluginCards,
            [sid]: [
              ...list.slice(-11),
              {
                id: `${pluginId}:${cardId}`,
                pluginId,
                cardId,
                text,
                directive: payload.directive && typeof payload.directive === 'object' ? payload.directive : null,
                receivedAt: Date.now(),
              },
            ],
          },
        };
      });
      break;
    }

    case 'sessions.changed':
    case 'session.title':
    case 'session.info': {
      // Optimistically patch cached session title when Hermes's LLM auto-titler lands a new title
      const nextTitle = typeof payload.title === 'string' ? payload.title.trim() : '';
      const targetSid = String(payload.session_id || sid || '');
      if (targetSid && nextTitle) {
        queryClient.setQueriesData<any>({ queryKey: ['sessions'] }, (old: any) => {
          if (!Array.isArray(old)) return old;
          let changed = false;
          const next = old.map((s: any) => {
            if (s && s.id === targetSid && s.title !== nextTitle) {
              changed = true;
              return { ...s, title: nextTitle };
            }
            return s;
          });
          return changed ? next : old;
        });
      }
      if (evt.type !== 'session.info' || nextTitle) {
        void queryClient.invalidateQueries({ queryKey: ['sessions'] });
        void queryClient.invalidateQueries({ queryKey: ['latest-session'] });
        void queryClient.invalidateQueries({ queryKey: ['inbox'] });
      }
      break;
    }
    case 'groups.changed': {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      const changedIds = Array.isArray(payload.room_ids) ? (payload.room_ids as string[]) : null;
      if (changedIds && changedIds.length > 0) {
        for (const rid of changedIds) {
          void queryClient.invalidateQueries({ queryKey: ['group-state', rid] });
          void queryClient.invalidateQueries({ queryKey: ['group-log', rid] });
        }
      } else {
        void queryClient.invalidateQueries({ queryKey: ['group-state'] });
        void queryClient.invalidateQueries({ queryKey: ['group-log'] });
      }
      break;
    }
    case 'cron.changed':
      void queryClient.invalidateQueries({ queryKey: ['cron-jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['inbox'] });
      break;
    case 'skills.changed':
      void queryClient.invalidateQueries({ queryKey: ['skills'] });
      break;
    case 'platforms.changed':
      void queryClient.invalidateQueries({ queryKey: ['messaging-platforms'] });
      break;
    case 'error':
      if (payload.message) toast.error(String(payload.message));
      break;
  }
});
