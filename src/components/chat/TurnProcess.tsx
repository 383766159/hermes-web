import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { ToolCallTrace, TurnProcessPart } from '@/types/gateway';
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer';
import { formatDurationMs, formatSafeValue } from '@/lib/format';
import { cn } from '@/lib/cn';

/**
 * Categorizes Hermes tool names into clean Chinese action verbs
 * matching PI-Desktop's semantic ProcessActivityGroup headers
 * (e.g. "搜索并读取文件 · 4 次操作", "执行命令 · 3 次操作").
 */
function classifyToolVerb(rawName: string): string {
  const n = (rawName || '').toLowerCase();
  if (n.includes('search') || n.includes('grep') || n.includes('find') || n === 'web_search') {
    return '搜索';
  }
  if (n === 'read_file' || n === 'view_file' || n.includes('read_')) {
    return '读取文件';
  }
  if (n === 'write_file' || n === 'patch' || n.includes('edit') || n.includes('replace')) {
    return '修改文件';
  }
  if (n === 'terminal' || n === 'bash' || n === 'exec' || n.includes('shell') || n.includes('command')) {
    return '执行命令';
  }
  if (n.includes('browser') || n === 'web_extract' || n.includes('fetch') || n.includes('navigate')) {
    return '浏览网页';
  }
  if (n.includes('delegate') || n.includes('subagent') || n === 'task') {
    return '委派子任务';
  }
  if (n.includes('memory') || n.includes('skill')) {
    return '检索记忆与技能';
  }
  if (n.includes('cron') || n.includes('schedule')) {
    return '管理定时任务';
  }
  if (n.includes('image') || n.includes('vision') || n.includes('video')) {
    return '处理多媒体';
  }
  return '调用工具';
}

function summarizeActivityPhrase(tools: ToolCallTrace[]): string {
  if (tools.length === 0) return '思考推理';
  const verbs: string[] = [];
  for (const t of tools) {
    const v = classifyToolVerb(t.name);
    if (!verbs.includes(v)) verbs.push(v);
  }
  if (verbs.length === 1) return verbs[0];
  if (verbs.length === 2) return `${verbs[0]}并${verbs[1]}`;
  return `${verbs[0]}、${verbs[1]}等`;
}

function quickArgText(args: unknown): string {
  if (!args) return '';
  if (typeof args === 'string') return args.trim().split('\n')[0].slice(0, 100);
  if (typeof args === 'object' && !Array.isArray(args)) {
    const a = args as Record<string, unknown>;
    const pick = a.command ?? a.cmd ?? a.path ?? a.file_path ?? a.query ?? a.url ?? a.pattern ?? a.name;
    if (typeof pick === 'string' && pick.trim()) return pick.trim().split('\n')[0].slice(0, 100);
  }
  return '';
}

function formatElapsedCompact(sec: number): string {
  if (sec <= 0) return '';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function SingleToolRow({ tool }: { tool: ToolCallTrace }) {
  const [open, setOpen] = useState(false);
  const isRunning = tool.status === 'running' || tool.status === 'generating';
  const isError = tool.status === 'error' || tool.ok === false;
  const preview = tool.preview || tool.summary || quickArgText(tool.args);
  const hasDetails = Boolean(tool.args || tool.result || tool.progress);
  const isTerminal = tool.name.toLowerCase().includes('terminal') || tool.name.toLowerCase().includes('bash');

  return (
    <div className="rounded-lg border border-[var(--border-subtle)]/75 bg-[var(--bg-surface)]/70 overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => hasDetails && setOpen((v) => !v)}
        className={cn(
          'w-full flex items-center gap-2 px-2.5 py-1.5 text-left transition-colors',
          hasDetails && 'hover:bg-[var(--bg-hover)] cursor-pointer',
        )}
      >
        {isRunning ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
        ) : isError ? (
          <XCircle className="w-3.5 h-3.5 text-[var(--err)] shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" />
        )}
        {isTerminal ? (
          <Terminal className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
        ) : (
          <Wrench className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
        )}
        <span className="font-mono-code text-[11.5px] font-medium text-[var(--text-primary)] shrink-0">
          {tool.name}
        </span>
        {preview && (
          <span className="font-mono-code text-[11px] text-[var(--text-muted)] truncate min-w-0 flex-1">
            {preview}
          </span>
        )}
        {tool.risk && (
          <span className="inline-flex items-center gap-0.5 rounded bg-[var(--warn-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warn)] shrink-0">
            <AlertTriangle className="w-2.5 h-2.5" />
            {tool.risk}
          </span>
        )}
        {tool.durationMs !== undefined && !isRunning && (
          <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
            {formatDurationMs(tool.durationMs)}
          </span>
        )}
        {hasDetails && (
          <ChevronRight
            className={cn('w-3 h-3 text-[var(--text-muted)] transition-transform shrink-0', open && 'rotate-90')}
          />
        )}
      </button>

      {open && hasDetails && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2 space-y-2 text-[11px]">
          {tool.args !== undefined && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">输入参数</div>
              <pre className="font-mono-code whitespace-pre-wrap break-all rounded-md bg-[var(--code-bg)] p-2 text-[var(--code-text)] max-h-40 overflow-auto">
                {formatSafeValue(tool.args)}
              </pre>
            </div>
          )}
          {tool.progress && isRunning && (
            <div className="text-[var(--accent)] font-mono-code">{tool.progress}</div>
          )}
          {tool.result !== undefined && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">返回结果</div>
              <pre className="font-mono-code whitespace-pre-wrap break-all rounded-md bg-[var(--code-bg)] p-2 text-[var(--code-text)] max-h-56 overflow-auto">
                {formatSafeValue(tool.result)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StepReasoningRow({ reasoning, streaming = false }: { reasoning: string; streaming?: boolean }) {
  const [open, setOpen] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const trimmed = reasoning.trim();

  useEffect(() => {
    if (streaming && !open && previewRef.current) {
      previewRef.current.scrollTop = previewRef.current.scrollHeight;
    }
  }, [trimmed, streaming, open]);

  if (!trimmed) return null;

  const snippet = trimmed.split('\n').map((l) => l.trim()).filter(Boolean).slice(-1)[0]?.slice(0, 72) || '';

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-full items-center gap-1.5 rounded-lg py-0.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
      >
        <Brain className={cn('w-3.5 h-3.5 shrink-0', streaming && 'text-[var(--accent)] animate-pulse')} />
        <span className={cn('shrink-0', streaming && 'shimmer-text font-medium')}>
          {streaming ? '深度思考中…' : '思考过程'}
        </span>
        <span className="text-[10.5px] opacity-65 tabular-nums shrink-0">
          · {trimmed.length.toLocaleString()} 字
        </span>
        {!open && snippet && (
          <span className="truncate max-w-[260px] text-[11px] opacity-60 hidden sm:inline">
            · {snippet}
          </span>
        )}
        <ChevronRight className={cn('w-3 h-3 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>

      {streaming && !open && (
        <div
          ref={previewRef}
          className="hb-think-stream max-h-[60px] overflow-hidden border-l-2 border-[var(--accent)]/40 pl-3 text-[11.5px] leading-relaxed text-[var(--text-muted)] whitespace-pre-wrap break-words"
        >
          {trimmed.slice(-500)}
        </div>
      )}

      {open && (
        <div className="border-l-2 border-[var(--border-subtle)] pl-3 py-0.5 text-xs leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap max-h-64 overflow-y-auto">
          {trimmed}
        </div>
      )}
    </div>
  );
}

/**
 * Compact semantic activity group line (PI-Desktop `ProcessActivityGroup`):
 * e.g. `✨ 搜索并执行命令 · 2 次操作 >`
 * Stays cleanly folded to 1 line between progress paragraphs; click expands tool rows & step reasoning.
 */
const ActivityGroupRow = memo(function ActivityGroupRow({
  tools,
  reasoning,
  isCurrentLive,
}: {
  tools: ToolCallTrace[];
  reasoning?: string;
  isCurrentLive: boolean;
}) {
  const [open, setOpen] = useState(false);
  const runningTool = [...tools].reverse().find((t) => t.status === 'running' || t.status === 'generating');
  const hasError = tools.some((t) => t.status === 'error' || t.ok === false);
  const phrase = useMemo(() => summarizeActivityPhrase(tools), [tools]);
  const activePreview = runningTool
    ? runningTool.preview || quickArgText(runningTool.args) || runningTool.name
    : '';
  const hasAnyContent = tools.length > 0 || Boolean(reasoning?.trim());

  if (!hasAnyContent) return null;

  // Reasoning-only step with zero tools
  if (tools.length === 0 && reasoning) {
    return <StepReasoningRow reasoning={reasoning} streaming={isCurrentLive} />;
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          'group/act w-full flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer',
          runningTool
            ? 'bg-[var(--accent-soft)]/50 border border-[var(--accent-border)]/70'
            : hasError
              ? 'bg-[var(--err-soft)]/35 border border-[var(--err)]/20 hover:bg-[var(--err-soft)]/50'
              : 'bg-[var(--bg-panel)]/75 border border-[var(--border-subtle)]/75 hover:bg-[var(--bg-hover)]',
        )}
      >
        {runningTool ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
        ) : (
          <Sparkles
            className={cn(
              'w-3.5 h-3.5 shrink-0',
              hasError ? 'text-[var(--err)]' : 'text-[var(--text-muted)] group-hover/act:text-[var(--accent)] transition-colors',
            )}
          />
        )}

        <span
          className={cn(
            'font-medium shrink-0',
            runningTool ? 'text-[var(--text-primary)] shimmer-text' : 'text-[var(--text-secondary)] group-hover/act:text-[var(--text-primary)]',
          )}
        >
          {phrase}
        </span>

        <span className="text-[var(--text-muted)]/60 shrink-0">·</span>

        <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
          {tools.length} 次操作
        </span>

        {runningTool && activePreview && (
          <span className="font-mono-code text-[11px] text-[var(--text-muted)] truncate min-w-0 flex-1 hidden sm:inline">
            · {runningTool.name}: {activePreview}
          </span>
        )}

        <ChevronRight
          className={cn(
            'w-3.5 h-3.5 text-[var(--text-muted)] ml-auto shrink-0 transition-transform duration-150',
            open && 'rotate-90',
          )}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden"
          >
            <div className="pl-3 ml-1.5 border-l border-[var(--border-subtle)] space-y-1.5 py-0.5">
              {reasoning && <StepReasoningRow reasoning={reasoning} streaming={false} />}
              {tools.map((t) => (
                <SingleToolRow key={t.callId} tool={t} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

export interface TurnProcessProps {
  parts: TurnProcessPart[];
  /** Currently streaming reasoning not yet attached to a tool call */
  liveReasoning?: string;
  /** Whether the turn is actively running right now */
  isActive: boolean;
  /** Whether a final trailing reply is already displayed below this process */
  hasFinalAnswer: boolean;
  /** Live turn start epoch ms for ticking clock */
  startedAt?: number;
  /** Optional explicit turn status for stopped/error badges */
  status?: 'streaming' | 'completed' | 'interrupted' | 'error';
  profileKey: string;
  sessionId?: string;
}

/**
 * Unified collapsible TurnProcess timeline (inspired by PI-Desktop's `TurnProcess.tsx`):
 * - Single header: `✨ 运行中 · 1m 28s · 6 个工具 ∨` / `✨ 运行完成 · 12 个工具 ∨`
 * - Chronologically interleaves human-readable progress paragraphs and compact semantic tool groups
 * - Open by default while running (or when there's no final reply); auto-folds cleanly once answered
 */
export const TurnProcess = memo(function TurnProcess({
  parts,
  liveReasoning,
  isActive,
  hasFinalAnswer,
  startedAt,
  status,
  profileKey,
  sessionId,
}: TurnProcessProps) {
  const [userToggled, setUserToggled] = useState<boolean | null>(null);
  const [elapsedSec, setElapsedSec] = useState(() =>
    startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0,
  );

  useEffect(() => {
    if (!isActive || !startedAt) return undefined;
    const sync = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [isActive, startedAt]);

  const totalTools = useMemo(
    () => parts.reduce((sum, p) => sum + (p.kind === 'activity' ? p.tools.length : 0), 0),
    [parts],
  );
  const progressCount = useMemo(
    () => parts.reduce((sum, p) => sum + (p.kind === 'progress' ? 1 : 0), 0),
    [parts],
  );
  const hasError = useMemo(
    () =>
      status === 'error' ||
      parts.some((p) => p.kind === 'activity' && p.tools.some((t) => t.status === 'error' || t.ok === false)),
    [parts, status],
  );

  // PI-Desktop automatic disclosure rule:
  // Active turns and answerless turns stay open; finished turns with an answer fold unless user opened them.
  const open = userToggled !== null ? userToggled : isActive || !hasFinalAnswer;

  const hasVisibleContent = parts.length > 0 || Boolean(liveReasoning?.trim());
  if (!hasVisibleContent) return null;

  const headerStatusLabel = isActive
    ? totalTools > 0
      ? '运行中'
      : '思考规划中'
    : status === 'interrupted'
      ? '已中断'
      : hasError
        ? '执行异常'
        : '运行完成';

  const elapsedText = isActive && startedAt ? formatElapsedCompact(elapsedSec) : '';

  return (
    <div className="mb-2.5">
      {/* Top Disclosure Header (PI-Desktop `✨ 运行完成 · 18m 14s · 86 个工具 ∨`) */}
      <button
        type="button"
        onClick={() => setUserToggled(!open)}
        aria-expanded={open}
        className="group/proc inline-flex items-center gap-1.5 rounded-lg py-1 pr-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
      >
        {isActive ? (
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] animate-pulse shrink-0" />
        ) : (
          <Sparkles
            className={cn(
              'w-3.5 h-3.5 shrink-0',
              hasError ? 'text-[var(--err)]' : 'text-[var(--text-muted)] group-hover/proc:text-[var(--accent)] transition-colors',
            )}
          />
        )}
        <span className={cn('font-medium', isActive ? 'text-[var(--text-primary)] shimmer-text' : 'text-[var(--text-secondary)]')}>
          {headerStatusLabel}
        </span>
        {elapsedText && (
          <>
            <span className="opacity-50">·</span>
            <span className="tabular-nums">{elapsedText}</span>
          </>
        )}
        {totalTools > 0 ? (
          <>
            <span className="opacity-50">·</span>
            <span className="tabular-nums">{totalTools} 个工具</span>
          </>
        ) : progressCount > 0 ? (
          <>
            <span className="opacity-50">·</span>
            <span className="tabular-nums">{progressCount} 个阶段</span>
          </>
        ) : null}
        <ChevronDown
          className={cn('w-3.5 h-3.5 opacity-70 transition-transform duration-150', !open && '-rotate-90')}
        />
      </button>

      {/* Interleaved Timeline Body */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-1.5 pl-3.5 ml-1.5 border-l border-[var(--border-subtle)]/90 space-y-2.5 py-0.5">
              {parts.map((part, idx) => {
                if (part.kind === 'progress') {
                  return (
                    <div
                      key={part.id}
                      className="text-[13.5px] leading-relaxed text-[var(--text-primary)]/90 [&_.prose]:text-[13.5px] [&_p]:my-0.5"
                    >
                      <MarkdownRenderer
                        content={part.text}
                        profile={profileKey}
                        sessionId={sessionId}
                      />
                    </div>
                  );
                }

                const isLast = idx === parts.length - 1;
                return (
                  <ActivityGroupRow
                    key={part.id}
                    tools={part.tools}
                    reasoning={part.reasoning}
                    isCurrentLive={isActive && isLast}
                  />
                );
              })}

              {liveReasoning?.trim() && (
                <StepReasoningRow reasoning={liveReasoning} streaming={isActive} />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
