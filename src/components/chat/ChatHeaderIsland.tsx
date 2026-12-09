import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Columns2,
  Loader2,
  Pencil,
  ShieldAlert,
  Terminal,
  Wrench,
} from 'lucide-react';
import { BotAvatar, type BotAvatarState } from '@/components/ui/BotAvatar';
import { PromptCachePill } from '@/components/chat/ContextArcGauge';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { ApprovalRequest, ProfileItem } from '@/types/gateway';
import { cn } from '@/lib/cn';

function GoArrow() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="-12 -12 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M-6 0H6M1.5 -4.5L6 0L1.5 4.5" />
    </svg>
  );
}

function ElapsedClock({ startedAt }: { startedAt: number }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
  useEffect(() => {
    setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    const id = window.setInterval(() => {
      setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  if (sec < 60) return <span className="tabular-nums">{sec}s</span>;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return <span className="tabular-nums">{m}m {String(s).padStart(2, '0')}s</span>;
}

export interface SubagentEntry {
  id: string;
  name: string;
  status: string;
  detail?: string;
  updatedAt: number;
}

export function ChatHeaderIsland({
  sessionId,
  sessionTitle,
  profileName,
  profile,
  avatarState,
  rightPanelOpen,
  onToggleRightPanel,
  renaming,
  renameVal,
  onRenameValChange,
  onStartRename,
  onSubmitRename,
  onCancelRename,
  pendingApprovals,
  onResolveApproval,
  subagents,
  isStreaming,
  streamStartedAt,
  activeToolName,
  cacheWarmUntil,
  cacheHitPct,
  splitPreviewOpen,
  onToggleSplitPreview,
}: {
  sessionId?: string;
  sessionTitle: string;
  profileName: string;
  profile?: ProfileItem;
  avatarState: BotAvatarState;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  renaming: boolean;
  renameVal: string;
  onRenameValChange: (v: string) => void;
  onStartRename: () => void;
  onSubmitRename: () => void;
  onCancelRename: () => void;
  pendingApprovals: ApprovalRequest[];
  onResolveApproval: (requestId: string, choice: 'once' | 'session' | 'always' | 'deny') => void;
  subagents: SubagentEntry[];
  isStreaming: boolean;
  streamStartedAt?: number;
  activeToolName?: string;
  cacheWarmUntil?: number | null;
  cacheHitPct?: number | null;
  splitPreviewOpen?: boolean;
  onToggleSplitPreview?: () => void;
}) {
  const [podOpen, setPodOpen] = useState(false);
  const islandRef = useRef<HTMLDivElement | null>(null);

  const runningSubagents = subagents.filter((s) => s.status === 'running' || s.status === 'started');
  const hasApprovals = pendingApprovals.length > 0;
  const hasRunningSubagents = runningSubagents.length > 0;
  const hasLiveTool = isStreaming && Boolean(activeToolName);
  const showIslandPod = hasApprovals || hasRunningSubagents || hasLiveTool;

  // Auto-collapse expanded pod once all approvals & active subagents clear
  useEffect(() => {
    if (!showIslandPod && podOpen) setPodOpen(false);
  }, [showIslandPod, podOpen]);

  // Close expanded island pod on Escape or outside pointerdown
  useEffect(() => {
    if (!podOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (islandRef.current && !islandRef.current.contains(e.target as Node)) {
        setPodOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPodOpen(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [podOpen]);

  const primaryApproval = pendingApprovals[0];
  const displayTitle = /^local-[0-9a-f]{16,}$/i.test(sessionTitle.trim())
    ? `对话 · ${sessionTitle.trim().slice(6, 12)}`
    : sessionTitle;

  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-x-0 top-0 z-20 flex-col items-center px-3 sm:px-4 pt-2.5',
        // On mobile portrait (< lg), the sleek top navbar already shows Bot/Session title;
        // only float the Dynamic Island pod when there is live activity (approval/subagent/tool) or renaming!
        showIslandPod || renaming ? 'flex' : 'hidden lg:flex',
      )}
    >
      {/* Soft top dissolve veil so messages fade naturally underneath the floating pill */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-16 -z-10"
        style={{
          background:
            'linear-gradient(to bottom, var(--bg-canvas) 22%, transparent 100%)',
        }}
      />

      {/* Unified Floating Glass Pill / Dynamic Island Container */}
      <div
        ref={islandRef}
        data-chat-header-island=""
        className={cn(
          'pointer-events-auto relative flex flex-col items-center max-w-full transition-all duration-200',
          showIslandPod
            ? cn(
                'hb-island-shell overflow-hidden',
                podOpen ? 'w-[min(540px,calc(100vw-24px))] rounded-[22px]' : 'w-[min(420px,calc(100vw-24px))] rounded-[22px]',
              )
            : 'max-w-[min(520px,calc(100%-24px))]',
        )}
      >
        {/* Top Row: Frosted Glass Pill */}
        {renaming ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmitRename();
            }}
            className={cn(
              'flex h-10 max-w-full items-center gap-2 px-2.5',
              !showIslandPod && 'hb-glass-pill rounded-full',
              showIslandPod && 'w-full justify-center',
            )}
          >
            <BotAvatar name={profileName} profile={profile} size={24} state={avatarState} live />
            <input
              value={renameVal}
              onChange={(e) => onRenameValChange(e.target.value)}
              onBlur={onSubmitRename}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelRename();
                }
              }}
              autoFocus
              aria-label="重命名会话"
              className="h-7 w-48 sm:w-56 max-w-full rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-strong)] px-3 text-center text-[13px] text-[var(--text-primary)] focus:outline-none"
            />
          </form>
        ) : (
          <div
            className={cn(
              'hb-pill-trigger group relative flex h-10 max-w-full min-w-0 items-center gap-2 pl-2 pr-3 transition-transform active:scale-[0.97]',
              showIslandPod
                ? 'w-full justify-between px-3'
                : 'hb-glass-pill rounded-full hover:bg-[var(--bg-surface)]',
            )}
            aria-expanded={rightPanelOpen}
          >
            <button
              type="button"
              onClick={onToggleRightPanel}
              title={rightPanelOpen ? '收起右侧工作台' : '展开右侧工作台'}
              className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer focus:outline-none"
            >
              <BotAvatar name={profileName} profile={profile} size={24} state={avatarState} live />
              <span className="min-w-0 truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                {displayTitle}
              </span>
              {isStreaming && !showIslandPod && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ok-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ok)] shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)] animate-pulse" />
                  {streamStartedAt ? <ElapsedClock startedAt={streamStartedAt} /> : '回复中'}
                </span>
              )}
              {!isStreaming && (
                <PromptCachePill
                  warmUntil={cacheWarmUntil}
                  cacheHitPct={cacheHitPct}
                  compact
                  onlyCountdown
                  className="hidden sm:inline-flex"
                />
              )}
              <span
                className="hb-pill-go hidden xl:inline-flex items-center justify-center overflow-hidden text-[var(--text-muted)] shrink-0"
                aria-hidden="true"
              >
                <GoArrow />
              </span>
            </button>

            <div className="flex items-center gap-0.5 shrink-0 -mr-1">
              {sessionId && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartRename();
                  }}
                  title="重命名会话"
                  aria-label="重命名会话"
                  className="touch-reveal inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-all cursor-pointer shrink-0"
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
              {onToggleSplitPreview && splitPreviewOpen && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSplitPreview();
                  }}
                  title="关闭分屏预览"
                  aria-label="关闭分屏预览"
                  className="hidden xl:inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)] transition-all cursor-pointer shrink-0"
                >
                  <Columns2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Dynamic Island Hanging Pod (Approvals / Active Subagents / Active Tool) */}
        <AnimatePresence initial={false}>
          {showIslandPod && (
            <motion.div
              key="island-pod"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              className="w-full border-t border-[var(--border-subtle)]"
            >
              {/* Compact Bar */}
              <button
                type="button"
                onClick={() => {
                  if (hasApprovals || hasRunningSubagents) {
                    setPodOpen((v) => !v);
                  } else {
                    onToggleRightPanel();
                  }
                }}
                aria-expanded={podOpen}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {hasApprovals ? (
                    <>
                      <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                      <span className="truncate font-medium text-[var(--warn)]">
                        等待审批：{primaryApproval?.tool_name || primaryApproval?.kind || '操作确认'}
                        {pendingApprovals.length > 1 ? ` (+${pendingApprovals.length - 1})` : ''}
                      </span>
                    </>
                  ) : hasRunningSubagents ? (
                    <>
                      <Loader2 className="w-3 h-3 text-[var(--accent)] animate-spin shrink-0" />
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {runningSubagents.length} 个子智能体运行中 · {runningSubagents[runningSubagents.length - 1]?.name}
                      </span>
                    </>
                  ) : (
                    <>
                      <Wrench className="w-3 h-3 text-[var(--ok)] animate-pulse shrink-0" />
                      <span className="truncate text-[var(--text-secondary)]">
                        正在调用 <span className="font-medium text-[var(--text-primary)]">{activeToolName}</span>
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0 text-[11px] text-[var(--text-muted)]">
                  {streamStartedAt && isStreaming && <ElapsedClock startedAt={streamStartedAt} />}
                  {(hasApprovals || hasRunningSubagents) && (
                    <ChevronDown
                      className={cn(
                        'w-3.5 h-3.5 transition-transform duration-200',
                        podOpen && 'rotate-180',
                      )}
                    />
                  )}
                </div>
              </button>

              {/* Expanded Island Panel */}
              <AnimatePresence initial={false}>
                {podOpen && (hasApprovals || hasRunningSubagents) && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="overflow-hidden border-t border-[var(--border-subtle)]"
                  >
                    <div className="max-h-72 overflow-y-auto p-3 space-y-2.5 text-xs">
                      {hasApprovals &&
                        pendingApprovals.map((req) => (
                          <div
                            key={req.request_id}
                            className="rounded-xl bg-[var(--bg-surface)] border border-[var(--warn)]/35 p-2.5 space-y-2"
                          >
                            <div className="flex items-start gap-2">
                              <ShieldAlert className="w-4 h-4 text-[var(--warn)] mt-0.5 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-[var(--text-primary)]">
                                    {req.tool_name || req.kind || '工具操作'}
                                  </span>
                                  {req.risk && <Badge tone="warn">{req.risk}</Badge>}
                                </div>
                                {req.description && (
                                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{req.description}</p>
                                )}
                              </div>
                            </div>
                            {req.command && (
                              <div className="flex items-center gap-1.5 rounded-lg bg-[var(--code-bg)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] font-mono-code overflow-x-auto">
                                <Terminal className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                                <code>{req.command}</code>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <Button
                                variant="danger"
                                size="xs"
                                onClick={() => onResolveApproval(req.request_id, 'deny')}
                              >
                                拒绝
                              </Button>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => onResolveApproval(req.request_id, 'session')}
                              >
                                本会话允许
                              </Button>
                              <Button
                                variant="primary"
                                size="xs"
                                onClick={() => onResolveApproval(req.request_id, 'once')}
                              >
                                允许一次
                              </Button>
                            </div>
                          </div>
                        ))}

                      {hasRunningSubagents && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-[var(--text-muted)]">活跃子智能体</div>
                          {runningSubagents.map((sub) => (
                            <div
                              key={sub.id}
                              className="flex items-start gap-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2.5 py-2"
                            >
                              <Loader2 className="w-3.5 h-3.5 mt-0.5 text-[var(--accent)] animate-spin shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-[var(--text-primary)] truncate">{sub.name}</div>
                                {sub.detail && (
                                  <div className="text-[11px] text-[var(--text-muted)] line-clamp-2 mt-0.5">
                                    {sub.detail}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
