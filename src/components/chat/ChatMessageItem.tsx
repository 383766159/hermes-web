import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  GitBranch,
  ListChecks,
  Loader2,
  Pencil,
  RotateCcw,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { LiveStreamingTurn, LiveTodoItem, SessionMessage, ToolCallTrace, TurnProcessPart } from '@/types/gateway';
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer';
import { ZoomableImage } from '@/components/ui/MediaElements';
import { BotAvatar, resolveBotAvatarState } from '@/components/ui/BotAvatar';
import { Badge } from '@/components/ui/Badge';
import { ContextMenu, type ContextMenuEntry } from '@/components/ui/ContextMenu';
import { ReplyGuide } from '@/components/chat/ReplyGuide';
import { InlineChangesCard } from '@/components/chat/InlineChangesCard';
import { TurnProcess } from '@/components/chat/TurnProcess';
import { ASSISTANT_HUGE_FOLD_LIMIT, computeFoldPreview, USER_FOLD_LIMIT } from '@/lib/fold';
import { copyTextReliable } from '@/lib/nativeBridge';
import { useLongPress } from '@/hooks/useLongPress';
import { useUiStore } from '@/stores/uiStore';
import {
  extractMessageImages,
  extractMessageText,
  formatDurationMs,
  formatSafeValue,
  formatTimeClock,
} from '@/lib/format';
import { cn } from '@/lib/cn';

function ThinkingBlock({
  reasoning,
  streaming,
  livePreview = false,
}: {
  reasoning: string;
  streaming?: boolean;
  livePreview?: boolean;
}) {
  // Default collapsed for settled history; while actively thinking (`livePreview`), show a calm 3-line rolling snippet
  const [open, setOpen] = useState(false);
  const [pausedFollow, setPausedFollow] = useState(false);
  const [fadeEdge, setFadeEdge] = useState<'none' | 'top' | 'bottom' | 'both'>('none');
  const scrollRef = useRef<HTMLDivElement>(null);
  const miniPreviewRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef(true);

  const syncFade = (el: HTMLDivElement | null) => {
    if (!el) return;
    const top = el.scrollTop > 4;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 4;
    const next = top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : 'none';
    setFadeEdge((prev) => (prev === next ? prev : next));
  };

  const latestLine = useMemo(() => {
    if (!streaming || !reasoning) return '';
    const lines = reasoning.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const t = lines[i].trim();
      if (t) return t.slice(0, 100);
    }
    return '';
  }, [reasoning, streaming]);

  // Snap to bottom whenever user opens the block while streaming, and keep following new tokens
  useEffect(() => {
    if (!open) return;
    if (streaming) {
      autoFollowRef.current = true;
      setPausedFollow(false);
    }
    const scrollToEnd = () => {
      const el = scrollRef.current;
      if (el && (streaming || autoFollowRef.current)) {
        el.scrollTop = el.scrollHeight;
      }
      syncFade(el);
    };
    scrollToEnd();
    const raf = requestAnimationFrame(scrollToEnd);
    const timer = window.setTimeout(scrollToEnd, 180); // catch post-expand motion height settle
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      const el = scrollRef.current;
      if (!el) return;
      if (streaming && autoFollowRef.current) {
        el.scrollTop = el.scrollHeight;
      }
      syncFade(el);
    } else if (livePreview && miniPreviewRef.current) {
      miniPreviewRef.current.scrollTop = miniPreviewRef.current.scrollHeight;
    }
  }, [reasoning, open, streaming, livePreview]);

  const handleThinkingScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    syncFade(el);
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (dist > 36) {
      if (autoFollowRef.current) {
        autoFollowRef.current = false;
        setPausedFollow(true);
      }
    } else if (dist < 20) {
      if (!autoFollowRef.current) {
        autoFollowRef.current = true;
        setPausedFollow(false);
      }
    }
  };

  if (!reasoning.trim()) return null;

  return (
    <div className="mb-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-full items-center gap-1.5 rounded-lg py-0.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
      >
        <Brain className={cn('w-3.5 h-3.5 shrink-0', streaming && 'animate-pulse text-[var(--accent)]')} />
        <span className={cn('shrink-0', streaming ? 'shimmer-text font-medium' : 'font-medium')}>
          {streaming ? '思考中…' : '思考过程'}
        </span>
        <span className="text-[11px] tabular-nums opacity-70 shrink-0">· {reasoning.length.toLocaleString()} 字</span>
        {streaming && !open && latestLine && (
          <span className="hidden sm:inline max-w-[280px] truncate text-[11px] opacity-60">
            · {latestLine}
          </span>
        )}
        <ChevronDown className={cn('w-3 h-3 shrink-0 transition-transform duration-150', open && 'rotate-180')} />
      </button>
      {!open && livePreview && streaming && (
        <div
          ref={miniPreviewRef}
          onClick={() => setOpen(true)}
          title="点击展开完整思考过程"
          className="mt-1 ml-1.5 max-h-[66px] overflow-y-auto border-l-2 border-[var(--accent)]/40 pl-3 py-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)] whitespace-pre-wrap [overflow-wrap:anywhere] cursor-pointer hover:text-[var(--text-secondary)] transition-colors"
        >
          {reasoning.slice(-600)}
        </div>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="relative mt-1 ml-1.5 border-l-2 border-[var(--border-subtle)] pl-3 py-1">
              <div
                ref={scrollRef}
                onScroll={handleThinkingScroll}
                data-fade={fadeEdge === 'none' ? undefined : fadeEdge}
                className="hb-think-fade max-h-60 overflow-y-auto pr-1 text-xs leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap [overflow-wrap:anywhere]"
              >
                {reasoning}
              </div>
              {streaming && pausedFollow && (
                <button
                  type="button"
                  onClick={() => {
                    autoFollowRef.current = true;
                    setPausedFollow(false);
                    if (scrollRef.current) {
                      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
                    }
                  }}
                  className="absolute bottom-1.5 right-2 inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)] shadow-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <ArrowDown className="w-2.5 h-2.5" /> 最新
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function quickArgPreview(args: unknown): string | undefined {
  if (!args) return undefined;
  let obj: any = args;
  if (typeof args === 'string') {
    const t = args.trim();
    if (t.startsWith('{')) {
      try {
        obj = JSON.parse(t);
      } catch {
        return t.slice(0, 80);
      }
    } else {
      return t.split('\n')[0].slice(0, 80);
    }
  }
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    const val =
      obj.command ??
      obj.cmd ??
      obj.url ??
      obj.urls?.[0] ??
      obj.query ??
      obj.path ??
      obj.file_path ??
      obj.name ??
      obj.skill_name ??
      obj.code;
    if (typeof val === 'string' && val.trim()) {
      return val.trim().split('\n')[0].slice(0, 80);
    }
  }
  return undefined;
}

function summarizeToolNames(tools: ToolCallTrace[]): string {
  const counts = new Map<string, number>();
  for (const t of tools) {
    counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
  }
  const parts = Array.from(counts.entries())
    .slice(0, 4)
    .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  if (counts.size > 4) parts.push(`等 ${counts.size} 类`);
  return parts.join('、');
}

function CompactToolStepRow({ tool }: { tool: ToolCallTrace }) {
  const [open, setOpen] = useState(false);
  const preview = tool.preview || tool.summary || quickArgPreview(tool.args);
  const durMs = tool.durationMs ?? (tool.completedAt ? tool.completedAt - tool.startedAt : undefined);
  const dur = durMs !== undefined && durMs > 0 ? formatDurationMs(durMs) : '';
  const hasDetail = tool.args !== undefined || tool.result !== undefined || Boolean(tool.progress);

  return (
    <div className={cn('text-xs', tool.risk && 'bg-[var(--warn-soft)]/50')}>
      <button
        type="button"
        disabled={!hasDetail}
        onClick={() => hasDetail && setOpen((v) => !v)}
        className={cn(
          'w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors',
          hasDetail ? 'hover:bg-[var(--bg-hover)] cursor-pointer' : 'cursor-default',
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          {tool.status === 'running' || tool.status === 'generating' ? (
            <Loader2 className="w-3 h-3 animate-spin text-[var(--accent)] shrink-0" />
          ) : tool.status === 'error' ? (
            <XCircle className="w-3 h-3 text-[var(--err)] shrink-0" />
          ) : (
            <CheckCircle2 className="w-3 h-3 text-[var(--ok)] shrink-0" />
          )}
          <span className="font-mono-code font-medium text-[11.5px] text-[var(--text-primary)] shrink-0">
            {tool.name}
          </span>
          {preview && (
            <span className="font-mono-code text-[11px] text-[var(--text-muted)] truncate">
              {preview}
            </span>
          )}
          {tool.status === 'running' && tool.percent !== undefined && (
            <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--accent-strong)] tabular-nums shrink-0">
              {tool.percent}%
            </span>
          )}
          {tool.risk && (
            <Badge tone="warn">
              <AlertTriangle className="w-2.5 h-2.5" /> {tool.risk}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-[10.5px] text-[var(--text-muted)] tabular-nums">
          {dur && <span>{dur}</span>}
          {hasDetail && (
            <ChevronRight className={cn('w-3 h-3 transition-transform', open && 'rotate-90')} />
          )}
        </div>
      </button>

      {open && hasDetail && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--code-bg)] px-3 py-2 space-y-2">
          {tool.args !== undefined && (
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
                参数
              </div>
              <pre className="max-h-36 overflow-auto text-[11px] font-mono-code text-[var(--text-secondary)] whitespace-pre-wrap break-all">
                {typeof tool.args === 'string' ? tool.args : JSON.stringify(tool.args, null, 2)}
              </pre>
            </div>
          )}
          {tool.result !== undefined && (
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
                输出
              </div>
              <pre className="max-h-48 overflow-auto text-[11px] font-mono-code text-[var(--text-primary)] whitespace-pre-wrap break-all">
                {typeof tool.result === 'string' ? tool.result : JSON.stringify(tool.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Calm, single-line collapsible summary bar for 1..N tool calls.
 * Auto-expands while actively streaming (`defaultExpanded`) so users can watch every step in real time,
 * and stays calmly collapsed in settled history transcripts.
 */
export function ToolActivityGroup({
  tools,
  defaultExpanded = false,
}: {
  tools: ToolCallTrace[];
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (defaultExpanded && expanded && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [defaultExpanded, expanded, tools.length]);

  const stats = useMemo(() => {
    const running = tools.filter((t) => t.status === 'running' || t.status === 'generating');
    const failed = tools.filter((t) => t.status === 'error');
    const done = tools.length - running.length;
    const activeTool = running[running.length - 1];
    const hasRisk = tools.some((t) => Boolean(t.risk));
    const totalMs = tools.reduce(
      (sum, t) => sum + (t.durationMs ?? (t.completedAt ? Math.max(0, t.completedAt - t.startedAt) : 0)),
      0,
    );
    return { running, failed, done, activeTool, hasRisk, totalMs };
  }, [tools]);

  if (tools.length === 0) return null;

  const isRunning = stats.running.length > 0;
  const single = tools.length === 1 ? tools[0] : null;
  const singlePreview = single ? single.preview || single.summary || quickArgPreview(single.args) : undefined;
  const activePreview = stats.activeTool
    ? stats.activeTool.preview || stats.activeTool.progress || quickArgPreview(stats.activeTool.args)
    : undefined;

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={cn(
          'inline-flex max-w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors cursor-pointer',
          stats.hasRisk
            ? 'border-[var(--warn)]/40 bg-[var(--warn-soft)] text-[var(--text-primary)]'
            : stats.failed.length > 0 && !isRunning
              ? 'border-[var(--err)]/30 bg-[var(--err-soft)] text-[var(--text-primary)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]',
        )}
      >
        {isRunning ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
        ) : stats.failed.length > 0 ? (
          <XCircle className="w-3.5 h-3.5 text-[var(--err)] shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" />
        )}

        {single ? (
          <span className="flex items-center gap-1.5 min-w-0">
            <Terminal className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            <span className="font-mono-code font-medium text-[var(--text-primary)] shrink-0">{single.name}</span>
            {singlePreview && (
              <span className="text-[11px] font-mono-code text-[var(--text-muted)] truncate max-w-[260px]">
                {singlePreview}
              </span>
            )}
          </span>
        ) : isRunning ? (
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="font-medium text-[var(--text-primary)] shrink-0">
              正在执行 <span className="font-mono-code">{stats.activeTool?.name}</span>
            </span>
            {activePreview && (
              <span className="hidden sm:inline text-[11px] font-mono-code text-[var(--text-muted)] truncate max-w-[200px]">
                {activePreview}
              </span>
            )}
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
              · 已完成 {stats.done}/{tools.length}
            </span>
          </span>
        ) : (
          <span className="flex items-center gap-1.5 min-w-0">
            <Wrench className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            <span className="font-medium text-[var(--text-primary)] shrink-0">
              已执行 {tools.length} 项工具
            </span>
            <span className="hidden sm:inline text-[11px] text-[var(--text-muted)] truncate max-w-[280px]">
              {summarizeToolNames(tools)}
            </span>
          </span>
        )}

        {!isRunning && stats.totalMs > 0 && (
          <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
            {formatDurationMs(stats.totalMs)}
          </span>
        )}

        <ChevronDown className={cn('w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150', expanded && 'rotate-180')} />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div
              ref={listRef}
              className="mt-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] divide-y divide-[var(--border-subtle)] max-h-72 overflow-y-auto"
            >
              {tools.map((t) => (
                <CompactToolStepRow key={t.callId} tool={t} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export interface GroupedChatEntry {
  key: string;
  domId: string;
  role: 'user' | 'assistant' | 'system';
  msg: SessionMessage;
  reasoning?: string;
  tools: ToolCallTrace[];
  /** Chronological interleaved progress paragraphs & semantic tool-activity groups (PI-Desktop TurnProcess) */
  processParts: TurnProcessPart[];
  /** True when `msg` carries a trailing final reply outside the collapsible process disclosure */
  hasFinalReply: boolean;
}

/**
 * Projects consecutive multi-step assistant/tool rows between user turns into a single
 * PI-Desktop-style interleaved TurnProcess (`progress` paragraphs ↔ semantic `activity` groups)
 * plus the trailing final answer.
 */
export function groupConversationMessages(messages: SessionMessage[]): GroupedChatEntry[] {
  const resultByCallId = new Map<string, SessionMessage>();
  for (const m of messages) {
    if (m.role === 'tool' && m.tool_call_id) {
      resultByCallId.set(String(m.tool_call_id), m);
    }
  }

  const matchedToolRows = new Set<SessionMessage>();
  const out: GroupedChatEntry[] = [];

  let processParts: TurnProcessPart[] = [];
  let flatTools: ToolCallTrace[] = [];
  let flatReasonings: string[] = [];
  let anchorMsg: SessionMessage | null = null;
  let anchorDomId = '';
  let candidateFinal: { msg: SessionMessage; domId: string; text: string; images: string[]; reasoning: string } | null = null;

  const pushActivity = (stepTools: ToolCallTrace[], reasoning: string, keyPrefix: string) => {
    const cleanReas = reasoning.trim() || undefined;
    if (stepTools.length === 0 && !cleanReas) return;
    flatTools.push(...stepTools);
    if (cleanReas) flatReasonings.push(cleanReas);

    const last = processParts[processParts.length - 1];
    if (last && last.kind === 'activity') {
      last.tools.push(...stepTools);
      if (cleanReas) {
        last.reasoning = last.reasoning ? `${last.reasoning}\n\n${cleanReas}` : cleanReas;
      }
      return;
    }
    processParts.push({
      kind: 'activity',
      id: `act-${keyPrefix}`,
      tools: [...stepTools],
      reasoning: cleanReas,
    });
  };

  const promoteCandidateToProgress = () => {
    if (!candidateFinal) return;
    if (candidateFinal.text) {
      processParts.push({
        kind: 'progress',
        id: `prog-${candidateFinal.domId}`,
        text: candidateFinal.text,
      });
    }
    if (candidateFinal.reasoning) {
      pushActivity([], candidateFinal.reasoning, `${candidateFinal.domId}-r`);
    }
    candidateFinal = null;
  };

  const flushTurn = () => {
    if (!anchorMsg && !candidateFinal) return;
    if (candidateFinal) {
      // Attach trailing reasoning (if any) as a final thinking step when process already exists,
      // or pass through when it's a pure reasoning+answer single-step reply.
      const finalParts = [...processParts];
      if (candidateFinal.reasoning) {
        finalParts.push({
          kind: 'activity',
          id: `act-final-${candidateFinal.domId}`,
          tools: [],
          reasoning: candidateFinal.reasoning,
        });
      }
      out.push({
        key: String(candidateFinal.msg.message_uid ?? candidateFinal.msg.id ?? candidateFinal.domId),
        domId: candidateFinal.domId,
        role: 'assistant',
        msg: candidateFinal.msg,
        reasoning: [...flatReasonings, ...(candidateFinal.reasoning ? [candidateFinal.reasoning] : [])].join('\n\n') || undefined,
        tools: flatTools,
        processParts: finalParts,
        hasFinalReply: true,
      });
    } else if (anchorMsg) {
      out.push({
        key: String(anchorMsg.message_uid ?? anchorMsg.id ?? anchorDomId),
        domId: anchorDomId,
        role: 'assistant',
        msg: anchorMsg,
        reasoning: flatReasonings.join('\n\n') || undefined,
        tools: flatTools,
        processParts,
        hasFinalReply: false,
      });
    }
    processParts = [];
    flatTools = [];
    flatReasonings = [];
    anchorMsg = null;
    anchorDomId = '';
    candidateFinal = null;
  };

  messages.forEach((msg, idx) => {
    const domId = `turn-msg-${idx}`;
    const role = msg.role;

    if (role === 'user' || role === 'system') {
      flushTurn();
      out.push({
        key: String(msg.message_uid ?? msg.id ?? domId),
        domId,
        role: role === 'user' ? 'user' : 'system',
        msg,
        tools: [],
        processParts: [],
        hasFinalReply: true,
      });
      return;
    }

    if (role === 'tool') {
      if (matchedToolRows.has(msg)) return;
      promoteCandidateToProgress();
      const text = extractMessageText(msg.content);
      if (!anchorMsg) {
        anchorMsg = msg;
        anchorDomId = domId;
      }
      pushActivity(
        [
          {
            callId: String(msg.tool_call_id ?? msg.id ?? `tool-${idx}`),
            name: msg.tool_name || 'tool_result',
            status: 'complete',
            ok: true,
            result: text,
            startedAt: Date.now(),
          },
        ],
        '',
        domId,
      );
      return;
    }

    // Assistant row
    const text = extractMessageText(msg.content).trim();
    const images = extractMessageImages(msg.content);
    const reasoning = (msg.reasoning || msg.thinking || '').trim();
    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];

    const stepTools: ToolCallTrace[] = calls.map((tc, ci) => {
      const cid = tc.id || `tc-${idx}-${ci}`;
      const matched = tc.id ? resultByCallId.get(String(tc.id)) : undefined;
      if (matched) matchedToolRows.add(matched);
      const args = tc.args ?? tc.function?.arguments;
      return {
        callId: cid,
        name: tc.name || tc.function?.name || 'tool',
        args,
        preview: quickArgPreview(args),
        result: matched ? extractMessageText(matched.content) : undefined,
        status: 'complete',
        ok: true,
        startedAt: Date.now(),
      };
    });

    if (!anchorMsg) {
      anchorMsg = msg;
      anchorDomId = domId;
    }

    // Mid-turn step with tool calls: any visible text alongside tools is a progress paragraph!
    if (stepTools.length > 0) {
      promoteCandidateToProgress();
      if (text) {
        processParts.push({
          kind: 'progress',
          id: `prog-${domId}`,
          text,
        });
      }
      pushActivity(stepTools, reasoning, domId);
      return;
    }

    // Pure reasoning step without visible text or tools
    if (!text && images.length === 0) {
      if (reasoning) {
        promoteCandidateToProgress();
        pushActivity([], reasoning, domId);
      }
      return;
    }

    // Assistant row with visible text/images and NO tool calls:
    // If we already held an earlier text-only message in this same turn, promote it as progress.
    if (candidateFinal) {
      promoteCandidateToProgress();
    }
    candidateFinal = { msg, domId, text, images, reasoning };
  });

  flushTurn();
  return out;
}

export const ChatMessageItem = memo(function ChatMessageItem({
  msg,
  botName,
  profileKey,
  sessionId,
  showHeader = true,
  domId,
  groupedTools,
  groupedReasoning,
  processParts,
  hasFinalReply = true,
  highlighted = false,
  onBranch,
  onEditResend,
  onRegenerate,
}: {
  msg: SessionMessage;
  botName: string;
  profileKey: string;
  sessionId?: string;
  showHeader?: boolean;
  domId?: string;
  groupedTools?: ToolCallTrace[];
  groupedReasoning?: string;
  processParts?: TurnProcessPart[];
  hasFinalReply?: boolean;
  highlighted?: boolean;
  onBranch?: () => void;
  onEditResend?: (nextText: string) => Promise<void> | void;
  onRegenerate?: () => Promise<void> | void;
}) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [resubmitting, setResubmitting] = useState(false);
  const [msgMenu, setMsgMenu] = useState<{ x: number; y: number; isTouch: boolean } | null>(null);
  const longPress = useLongPress();
  const replyBoxRef = useRef<HTMLDivElement | null>(null);
  const chatLayout = useUiStore((s) => s.chatLayout);
  const role = msg.role;
  const text = extractMessageText(msg.content);
  const images = extractMessageImages(msg.content);
  const reasoning = groupedReasoning ?? (msg.reasoning || msg.thinking || '');

  const userFold = useMemo(
    () => (role === 'user' ? computeFoldPreview(text, USER_FOLD_LIMIT, false) : null),
    [role, text],
  );
  const assistantFold = useMemo(
    () => (role === 'assistant' ? computeFoldPreview(text, ASSISTANT_HUGE_FOLD_LIMIT, true) : null),
    [role, text],
  );

  if (role === 'system') {
    return (
      <div id={domId} className="my-2 flex justify-center">
        <span className="rounded-full bg-[var(--bg-surface-2)] px-3 py-1 text-[11px] text-[var(--text-muted)]">
          {text.slice(0, 140)}
        </span>
      </div>
    );
  }

  const isUser = role === 'user';

  const handleCopy = () => {
    void copyTextReliable(text).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }
    });
  };

  const userMenuItems: ContextMenuEntry[] = [
    ...(text
      ? [
          {
            id: 'copy-user',
            label: '复制消息',
            icon: <Copy className="w-4 h-4" />,
            onSelect: handleCopy,
          },
        ]
      : []),
    ...(text && onEditResend
      ? [
          {
            id: 'edit-resend',
            label: '编辑并重新发送',
            icon: <Pencil className="w-4 h-4" />,
            onSelect: () => {
              setEditDraft(text);
              setEditing(true);
            },
          },
        ]
      : []),
  ];

  const assistantMenuItems: ContextMenuEntry[] = [
    ...(text
      ? [
          {
            id: 'copy-assistant',
            label: '复制回复全文',
            icon: <Copy className="w-4 h-4" />,
            onSelect: handleCopy,
          },
        ]
      : []),
    ...(onRegenerate
      ? [
          {
            id: 'regen',
            label: '重新生成回复',
            icon: <RotateCcw className="w-4 h-4" />,
            onSelect: () => void onRegenerate(),
          },
        ]
      : []),
    ...(onBranch
      ? [
          {
            id: 'branch',
            label: '从此处创建分支',
            icon: <GitBranch className="w-4 h-4" />,
            onSelect: onBranch,
          },
        ]
      : []),
  ];

  if (isUser) {
    const isFolded = Boolean(userFold && !expanded);

    const submitEdit = async () => {
      const next = editDraft.trim();
      if (!next || !onEditResend || resubmitting) return;
      setResubmitting(true);
      try {
        await onEditResend(next);
        setEditing(false);
      } finally {
        setResubmitting(false);
      }
    };

    return (
      <article
        id={domId}
        className={cn(
          'group flex flex-col items-end py-3 transition-all',
          highlighted && 'rounded-2xl bg-[var(--accent-soft)]/35 ring-1 ring-[var(--accent)]/50 px-2.5 -mx-2.5',
        )}
      >
        {editing ? (
          <div className="w-full max-w-[88%] sm:max-w-[78%] rounded-2xl border border-[var(--accent)]/50 bg-[var(--bg-surface)] p-3 shadow-xs space-y-2">
            <textarea
              rows={Math.min(8, Math.max(2, editDraft.split('\n').length))}
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditing(false);
                } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submitEdit();
                }
              }}
              autoFocus
              className="w-full resize-y bg-transparent text-sm leading-relaxed text-[var(--text-primary)] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>编辑后将从此轮重新生成回复 · ⌘/Ctrl+Enter 提交</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={resubmitting}
                  onClick={() => setEditing(false)}
                  className="rounded-lg px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={resubmitting || !editDraft.trim()}
                  onClick={() => void submitEdit()}
                  className="rounded-lg bg-ink-btn px-3 py-1 text-xs font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  {resubmitting ? '重发中…' : '保存并重发'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div
              {...(userMenuItems.length > 0
                ? longPress.bind((pos) => setMsgMenu({ x: pos.x, y: pos.y, isTouch: true }))
                : {})}
              onContextMenu={(e) => {
                if (userMenuItems.length === 0) return;
                e.preventDefault();
                setMsgMenu({ x: e.clientX, y: e.clientY, isTouch: false });
              }}
              className="long-press-target max-w-[85%] sm:max-w-[74%] rounded-2xl px-4 py-2.5 text-[0.9375rem] leading-relaxed border border-[var(--bubble-user-border)]"
              style={{
                background: 'var(--bubble-user)',
                color: 'var(--bubble-user-text, var(--text-primary))',
              }}
            >
              {images.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {images.map((src, i) => (
                    <ZoomableImage
                      key={i}
                      src={src}
                      alt={`附件 ${i + 1}`}
                      filename={`attachment-${i + 1}.png`}
                      profile={profileKey}
                      sessionId={sessionId}
                      maxHeightClass="max-h-52"
                      maxWidthClass="max-w-xs"
                      className="my-0"
                    />
                  ))}
                </div>
              )}
              <div className={cn('whitespace-pre-wrap [overflow-wrap:anywhere]', isFolded && 'hb-fold-fade')}>
                {isFolded && userFold ? userFold.preview : text}
              </div>
              {userFold && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="mt-1.5 inline-flex items-center gap-1 rounded-md text-xs font-medium opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
                >
                  {expanded
                    ? '收起长消息'
                    : `展开全部（${userFold.totalLines} 行 · ${userFold.totalChars.toLocaleString()} 字）`}
                </button>
              )}
            </div>
            <div className="touch-reveal mt-1 flex items-center gap-2.5 text-[10.5px] text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity">
              {msg.timestamp && <span className="tabular-nums">{formatTimeClock(msg.timestamp)}</span>}
              {text && (
                <button type="button" onClick={handleCopy} className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer">
                  {copied ? <Check className="w-3 h-3 text-[var(--ok)]" /> : <Copy className="w-3 h-3" />}
                  {copied ? '已复制' : '复制'}
                </button>
              )}
              {text && onEditResend && (
                <button
                  type="button"
                  onClick={() => {
                    setEditDraft(text);
                    setEditing(true);
                  }}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Pencil className="w-3 h-3" /> 编辑重发
                </button>
              )}
            </div>
          </>
        )}
        <ContextMenu
          open={Boolean(msgMenu) && userMenuItems.length > 0}
          x={msgMenu?.x ?? 0}
          y={msgMenu?.y ?? 0}
          asSheet={msgMenu?.isTouch}
          title="我的消息"
          items={userMenuItems}
          onClose={() => setMsgMenu(null)}
        />
      </article>
    );
  }

  const toolsToShow: ToolCallTrace[] =
    groupedTools ??
    (Array.isArray(msg.tool_calls)
      ? msg.tool_calls.map((tc, i) => ({
          callId: tc.id || String(i),
          name: tc.name || tc.function?.name || 'tool',
          args: tc.args ?? tc.function?.arguments,
          preview: quickArgPreview(tc.args ?? tc.function?.arguments),
          status: 'complete' as const,
          startedAt: Date.now(),
        }))
      : []);

  const isAssistantFolded = Boolean(assistantFold && !expanded);

  // Editorial calm assistant turn (or optional soft bubble layout) + floating ReplyGuide for tall replies
  return (
    <article
      id={domId}
      className={cn(
        'group transition-all',
        showHeader ? 'pt-4 pb-1.5' : 'py-1',
        highlighted && 'rounded-2xl bg-[var(--accent-soft)]/30 ring-1 ring-[var(--accent)]/50 px-2.5 -mx-2.5',
      )}
    >
      {showHeader && (
        <div
          {...(assistantMenuItems.length > 0
            ? longPress.bind((pos) => setMsgMenu({ x: pos.x, y: pos.y, isTouch: true }))
            : {})}
          onContextMenu={(e) => {
            if (assistantMenuItems.length === 0) return;
            e.preventDefault();
            setMsgMenu({ x: e.clientX, y: e.clientY, isTouch: false });
          }}
          className="long-press-target mb-1.5 flex items-center gap-2"
        >
          <BotAvatar name={profileKey} size={22} />
          <span className="text-[13px] font-semibold text-[var(--text-primary)]">{botName}</span>
          {msg.timestamp && (
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">{formatTimeClock(msg.timestamp)}</span>
          )}
        </div>
      )}

      <div className="pl-0 sm:pl-7">
        {processParts && processParts.length > 0 ? (
          <TurnProcess
            parts={processParts}
            isActive={false}
            hasFinalAnswer={hasFinalReply && (Boolean(text) || images.length > 0)}
            profileKey={profileKey}
            sessionId={sessionId}
          />
        ) : (
          <>
            {reasoning && <ThinkingBlock reasoning={reasoning} />}
            {toolsToShow.length > 0 && <ToolActivityGroup tools={toolsToShow} />}
          </>
        )}

        {hasFinalReply && images.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-2">
            {images.map((src, i) => (
              <ZoomableImage
                key={i}
                src={src}
                alt={`图片 ${i + 1}`}
                filename={`image-${i + 1}.png`}
                profile={profileKey}
                sessionId={sessionId}
                maxHeightClass="max-h-60"
                maxWidthClass="max-w-sm"
                className="my-0"
              />
            ))}
          </div>
        )}

        {hasFinalReply && text && (
          <div
            ref={replyBoxRef}
            className={cn(
              chatLayout === 'bubble' &&
                'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-3',
              isAssistantFolded && 'hb-fold-fade',
            )}
          >
            <MarkdownRenderer
              content={isAssistantFolded && assistantFold ? assistantFold.preview : text}
              profile={profileKey}
              sessionId={sessionId}
            />
            {assistantFold && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[var(--bg-surface-2)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {expanded ? '收起超长回复' : `展开全部（${assistantFold.totalChars.toLocaleString()} 字）`}
              </button>
            )}
            <ReplyGuide boxRef={replyBoxRef} active={!isAssistantFolded && text.length > 420} />
          </div>
        )}

        {toolsToShow.length > 0 && <InlineChangesCard tools={toolsToShow} />}

        {hasFinalReply && text && (
          <div className="touch-reveal mt-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-[var(--ok)]" /> : <Copy className="w-3 h-3" />}
              {copied ? '已复制' : '复制'}
            </button>
            {onRegenerate && (
              <button
                type="button"
                onClick={() => void onRegenerate()}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> 重新生成
              </button>
            )}
            {onBranch && (
              <button
                type="button"
                onClick={onBranch}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <GitBranch className="w-3 h-3" /> 分支
              </button>
            )}
          </div>
        )}
      </div>
      <ContextMenu
        open={Boolean(msgMenu) && assistantMenuItems.length > 0}
        x={msgMenu?.x ?? 0}
        y={msgMenu?.y ?? 0}
        asSheet={msgMenu?.isTouch}
        title={botName}
        items={assistantMenuItems}
        onClose={() => setMsgMenu(null)}
      />
    </article>
  );
});

function LiveTodoChecklist({ todos }: { todos: LiveTodoItem[] }) {
  if (todos.length === 0) return null;
  const doneCount = todos.filter((t) => t.status === 'completed' || t.status === 'done').length;

  return (
    <div className="mb-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 text-xs">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <ListChecks className="w-3.5 h-3.5 text-[var(--accent)]" />
          执行计划
        </span>
        <span className="tabular-nums text-[var(--text-muted)]">
          {doneCount}/{todos.length}
        </span>
      </div>
      <div className="space-y-1">
        {todos.map((item, idx) => {
          const isDone = item.status === 'completed' || item.status === 'done';
          const isActive = item.status === 'in_progress' || item.status === 'running';
          return (
            <div key={item.id || idx} className="flex items-start gap-2 leading-snug">
              {isDone ? (
                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-[var(--ok)] shrink-0" />
              ) : isActive ? (
                <Loader2 className="w-3.5 h-3.5 mt-0.5 animate-spin text-[var(--accent)] shrink-0" />
              ) : (
                <Circle className="w-3.5 h-3.5 mt-0.5 text-[var(--text-muted)]/60 shrink-0" />
              )}
              <span
                className={cn(
                  'min-w-0 flex-1',
                  isDone
                    ? 'text-[var(--text-muted)] line-through'
                    : isActive
                      ? 'text-[var(--text-primary)] font-medium'
                      : 'text-[var(--text-secondary)]',
                )}
              >
                {item.content}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LiveStreamingMessage({
  turn,
  botName,
  profileKey,
}: {
  turn: LiveStreamingTurn;
  botName: string;
  profileKey: string;
}) {
  const isStreaming = turn.status === 'streaming';
  const [elapsedSec, setElapsedSec] = useState(() =>
    Math.max(0, Math.floor((Date.now() - turn.startedAt) / 1000)),
  );

  useEffect(() => {
    if (!isStreaming) return;
    const sync = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - turn.startedAt) / 1000)));
    sync();
    const timer = window.setInterval(sync, 1000);
    return () => clearInterval(timer);
  }, [isStreaming, turn.startedAt]);

  const activeTool = [...turn.tools].reverse().find((t) => t.status === 'running' || t.status === 'generating');
  const liveState = resolveBotAvatarState({
    streaming: isStreaming,
    reasoning: turn.reasoning,
    text: turn.text,
    activeToolName: activeTool?.name,
  });

  const phaseLabel = useMemo(() => {
    if (!isStreaming) return '';
    if (activeTool) {
      return activeTool.status === 'generating'
        ? `准备调用 ${activeTool.name}…`
        : `正在执行 ${activeTool.name}…`;
    }
    if (turn.text) return '生成回复中…';
    if (turn.reasoning) return '深度思考中…';
    if (turn.statusText) return turn.statusText;
    return '思考与规划中…';
  }, [isStreaming, activeTool, turn.text, turn.reasoning, turn.statusText]);

  const elapsedLabel =
    elapsedSec >= 60 ? `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s` : elapsedSec > 0 ? `${elapsedSec}s` : '';

  const hasAnyProgress =
    Boolean(turn.reasoning) ||
    Boolean(turn.stepReasoning) ||
    turn.timeline.length > 0 ||
    turn.tools.length > 0 ||
    turn.interimSegments.length > 0 ||
    turn.todos.length > 0 ||
    Boolean(turn.text);

  return (
    <motion.article
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="pt-4 pb-2"
    >
      <div className="mb-1.5 flex items-center gap-2 flex-wrap">
        <BotAvatar name={profileKey} size={22} live state={liveState} />
        <span className="text-[13px] font-semibold text-[var(--text-primary)]">{botName}</span>
        {isStreaming && (
          <span className="max-w-[260px] truncate text-[11px] font-medium shimmer-text">{phaseLabel}</span>
        )}
        {isStreaming && elapsedLabel && (
          <span className="text-[10.5px] tabular-nums text-[var(--text-muted)]">{elapsedLabel}</span>
        )}
        {turn.status === 'interrupted' && <Badge tone="warn">已中断</Badge>}
        {turn.status === 'error' && <Badge tone="err">出错</Badge>}
      </div>

      <div className="pl-7 space-y-2">
        {(turn.timeline.length > 0 || Boolean(turn.stepReasoning.trim())) && (
          <TurnProcess
            parts={turn.timeline}
            liveReasoning={turn.stepReasoning}
            isActive={isStreaming}
            hasFinalAnswer={Boolean(turn.text.trim())}
            startedAt={turn.startedAt}
            status={turn.status === 'tool_wait' ? 'streaming' : turn.status}
            profileKey={profileKey}
            sessionId={turn.sessionId}
          />
        )}

        {turn.todos.length > 0 && <LiveTodoChecklist todos={turn.todos} />}

        {isStreaming && turn.statusText && !activeTool && (
          <div className="inline-flex max-w-full items-center gap-2 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)]">
            <Loader2 className="w-3 h-3 animate-spin text-[var(--accent)] shrink-0" />
            <span className="truncate">{turn.statusText}</span>
          </div>
        )}

        {turn.text ? (
          <MarkdownRenderer
            content={turn.text}
            streaming={isStreaming}
            profile={profileKey}
            sessionId={turn.sessionId}
          />
        ) : isStreaming && !hasAnyProgress ? (
          <div className="flex items-center gap-2 py-1 text-xs text-[var(--text-muted)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{turn.statusText || '正在连接模型并规划步骤…'}</span>
          </div>
        ) : null}

        {turn.error && (
          <div className="mt-2 rounded-xl bg-[var(--err-soft)] px-3 py-2 text-xs text-[var(--err)]">
            {formatSafeValue(turn.error)}
          </div>
        )}
      </div>
    </motion.article>
  );
}
