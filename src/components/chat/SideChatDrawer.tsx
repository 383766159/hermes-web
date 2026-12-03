import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, Loader2, MessageSquareDashed, RotateCcw, Square, X } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { wsPool } from '@/lib/ws';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

interface SideEntry {
  id: string;
  question: string;
  answer: string;
  status: 'answering' | 'done' | 'error' | 'cancelled';
  error?: string;
}

/**
 * Non-blocking `/side` drawer inspired by DS-Bot's `side-chat.js`.
 * Branches a lightweight isolated Hermes session on first question so users can ask
 * follow-ups about ongoing work without interrupting the main streaming turn.
 */
export function SideChatDrawer({
  open,
  onClose,
  mainSessionId,
  profile,
  botName,
  pendingQuestion,
  onConsumePending,
}: {
  open: boolean;
  onClose: () => void;
  mainSessionId?: string;
  profile: string;
  botName: string;
  pendingQuestion: string | null;
  onConsumePending: () => void;
}) {
  const [sideSessionId, setSideSessionId] = useState<string | null>(null);
  const [entries, setEntries] = useState<SideEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const activeEntryIdRef = useRef<string | null>(null);

  const beginStreamingTurn = useChatStore((s) => s.beginStreamingTurn);
  const dismissLiveTurn = useChatStore((s) => s.dismissLiveTurn);
  const sideLiveTurn = useChatStore((s) => (sideSessionId ? s.liveTurns[sideSessionId] : undefined));

  // Reset side drawer session when switching to a different main session or Bot
  useEffect(() => {
    setSideSessionId(null);
    setEntries([]);
    activeEntryIdRef.current = null;
  }, [mainSessionId, profile]);

  // Sync streaming deltas from chatStore into the currently answering side entry
  useEffect(() => {
    const entryId = activeEntryIdRef.current;
    if (!entryId || !sideLiveTurn) return;

    setEntries((prev) =>
      prev.map((e) => {
        if (e.id !== entryId) return e;
        if (sideLiveTurn.status === 'streaming' || sideLiveTurn.status === 'tool_wait') {
          return { ...e, answer: sideLiveTurn.text || e.answer, status: 'answering' };
        }
        if (sideLiveTurn.status === 'completed') {
          return { ...e, answer: sideLiveTurn.text || e.answer, status: 'done' };
        }
        if (sideLiveTurn.status === 'interrupted') {
          return { ...e, answer: sideLiveTurn.text || e.answer, status: 'cancelled' };
        }
        if (sideLiveTurn.status === 'error') {
          return { ...e, answer: sideLiveTurn.text || e.answer, status: 'error', error: sideLiveTurn.error };
        }
        return e;
      }),
    );

    if (sideLiveTurn.status === 'completed' || sideLiveTurn.status === 'interrupted' || sideLiveTurn.status === 'error') {
      activeEntryIdRef.current = null;
    }
  }, [sideLiveTurn]);

  // Auto-scroll side thread on new text or entries
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries, sideLiveTurn?.text]);

  // Focus input when drawer opens
  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 140);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open]);

  const isAnswering =
    submitting ||
    entries.some((e) => e.status === 'answering') ||
    sideLiveTurn?.status === 'streaming';

  const ensureSideSession = async (): Promise<string> => {
    if (sideSessionId) return sideSessionId;
    let newSid: string | undefined;
    if (mainSessionId) {
      try {
        const res: any = await wsPool.mutateSession(mainSessionId, 'branch', {}, profile);
        newSid = res?.session_id || res?.branched_session_id;
      } catch {
        // Fallback to a fresh standalone session if branching is unavailable
      }
    }
    if (!newSid) {
      const created = await wsPool.createSession(profile);
      newSid = created.session_id;
    }
    if (!newSid) throw new Error('无法创建侧边追问会话');
    await wsPool.resumeSession(newSid, profile, true).catch(() => undefined);
    setSideSessionId(newSid);
    return newSid;
  };

  const askQuestion = async (raw: string) => {
    const question = raw.trim();
    if (!question || isAnswering) return;
    setSubmitting(true);
    const entryId = `side-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    activeEntryIdRef.current = entryId;
    setEntries((prev) => [...prev, { id: entryId, question, answer: '', status: 'answering' }]);

    try {
      const sid = await ensureSideSession();
      beginStreamingTurn(sid);
      await wsPool.submitPrompt(sid, question, profile);
    } catch (err) {
      activeEntryIdRef.current = null;
      const msg = (err as Error).message || '发送失败';
      setEntries((prev) =>
        prev.map((e) => (e.id === entryId ? { ...e, status: 'error', error: msg } : e)),
      );
      toast.error(`侧边追问失败：${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  // Consume initial `/side <question>` passed from main composer
  useEffect(() => {
    if (!open || !pendingQuestion) return;
    const q = pendingQuestion;
    onConsumePending();
    void askQuestion(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingQuestion]);

  const handleStop = async () => {
    if (!sideSessionId) return;
    try {
      await wsPool.interruptSession(sideSessionId, profile);
      dismissLiveTurn(sideSessionId);
      const entryId = activeEntryIdRef.current;
      activeEntryIdRef.current = null;
      if (entryId) {
        setEntries((prev) => prev.map((e) => (e.id === entryId ? { ...e, status: 'cancelled' } : e)));
      }
    } catch (err) {
      toast.error(`终止失败：${(err as Error).message}`);
    }
  };

  const handleReset = () => {
    if (sideSessionId) dismissLiveTurn(sideSessionId);
    setSideSessionId(null);
    setEntries([]);
    activeEntryIdRef.current = null;
    setDraft('');
    inputRef.current?.focus();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ opacity: 0, x: 24, scale: 0.98 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 20, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          aria-label="侧边追问"
          className="hb-island-shell absolute top-16 bottom-24 right-4 z-30 flex w-[360px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <BotAvatar name={profile} size={22} live state={isAnswering ? 'thinking' : 'idle'} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <span className="truncate">侧边追问</span>
                  <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.2 text-[10px] font-mono-code text-[var(--accent)]">
                    /side
                  </span>
                </div>
                <div className="truncate text-[10.5px] text-[var(--text-muted)]">
                  向 {botName} 追问，不打断主对话
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="清空并开始新的侧边追问"
                  aria-label="清空侧边追问"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                title="关闭侧边追问"
                aria-label="关闭侧边追问"
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Scrollable Q&A Thread */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
            {entries.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center px-4 py-8">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--bg-surface-2)] text-[var(--text-muted)] mb-2.5">
                  <MessageSquareDashed className="w-5 h-5" />
                </span>
                <div className="text-xs font-medium text-[var(--text-primary)]">不打断主任务的快速追问</div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  自动承接当前对话上下文；主任务执行期间也可随时追问细节，或直接在主输入框键入 <code className="font-mono-code">/side 问题</code>。
                </p>
              </div>
            ) : (
              entries.map((entry) => (
                <div key={entry.id} className="space-y-2">
                  <div className="flex justify-end">
                    <div
                      className="max-w-[86%] rounded-2xl px-3 py-1.5 text-xs leading-relaxed border border-[var(--bubble-user-border)] [overflow-wrap:anywhere] whitespace-pre-wrap"
                      style={{
                        background: 'var(--bubble-user)',
                        color: 'var(--bubble-user-text, var(--text-primary))',
                      }}
                    >
                      {entry.question}
                    </div>
                  </div>

                  <div className="text-xs leading-relaxed text-[var(--text-primary)]">
                    {entry.answer ? (
                      <MarkdownRenderer content={entry.answer} streaming={entry.status === 'answering'} />
                    ) : entry.status === 'answering' ? (
                      <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                        <Loader2 className="w-3 h-3 animate-spin text-[var(--accent)]" />
                        <span className="shimmer-text">正在回答…</span>
                      </div>
                    ) : null}
                    {entry.status === 'cancelled' && (
                      <div className="mt-1 text-[11px] text-[var(--text-muted)]">已取消回答</div>
                    )}
                    {entry.status === 'error' && (
                      <div className="mt-1 rounded-lg bg-[var(--err-soft)] px-2.5 py-1.5 text-[11px] text-[var(--err)]">
                        {entry.error || '回答出错'}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Bottom Follow-Up Input */}
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-2.5 shrink-0">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (!isAnswering && draft.trim()) {
                      const q = draft;
                      setDraft('');
                      void askQuestion(q);
                    }
                  }
                }}
                placeholder="追问当前进展或细节…"
                className={cn(
                  'flex-1 resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none max-h-28',
                )}
              />
              {isAnswering ? (
                <button
                  type="button"
                  onClick={() => void handleStop()}
                  title="停止回答"
                  aria-label="停止侧边回答"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--err)] text-white hover:opacity-90 active:scale-90 transition-all cursor-pointer shrink-0"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!draft.trim()}
                  onClick={() => {
                    const q = draft;
                    setDraft('');
                    void askQuestion(q);
                  }}
                  title="发送追问"
                  aria-label="发送侧边追问"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent)] text-white hover:opacity-90 active:scale-90 disabled:opacity-30 transition-all cursor-pointer shrink-0"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
