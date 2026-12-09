import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowUpRight, ChevronDown, ChevronUp, Loader2, Plug, Search, Users, X } from 'lucide-react';
import { pickLatestSession, useBotDeliveries, useProfiles, useSessionMessages, useSessions } from '@/hooks/useGatewayQueries';
import { useChatAutoScroll } from '@/hooks/useChatAutoScroll';
import { useUiStore } from '@/stores/uiStore';
import { extractSessionUsagePatch, useChatStore } from '@/stores/chatStore';
import { useQueueStore } from '@/stores/queueStore';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { extractMessageText } from '@/lib/format';
import { getProfileDisplayName } from '@/lib/profiles';
import { ChatMessageItem, LiveStreamingMessage, groupConversationMessages } from '@/components/chat/ChatMessageItem';
import { ChatComposer, type StagedAttachment } from '@/components/chat/ChatComposer';
import { ApprovalBanner } from '@/components/chat/ApprovalBanner';
import { ChatInspector } from '@/components/chat/ChatInspector';
import { ChatHeaderIsland } from '@/components/chat/ChatHeaderIsland';
import { SideChatDrawer } from '@/components/chat/SideChatDrawer';
import { BotAvatar, resolveBotAvatarState } from '@/components/ui/BotAvatar';
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer';
import { Skeleton } from '@/components/ui/EmptyState';
import type { SessionMessage } from '@/types/gateway';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

const EMPTY_MESSAGES: SessionMessage[] = [];
const EMPTY_SUBAGENTS: Array<{ id: string; name: string; status: string; detail?: string; updatedAt: number }> = [];

const QUICK_STARTERS = [
  '查看当前服务器与网关健康状态',
  '总结我最近几个会话里的关键结论',
  '帮我写一个定时巡检脚本',
  '检查当前工作区 Git 状态',
];

function useIsXlDesktop(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1280px)').matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return matches;
}

export function ChatPage() {
  const isXlDesktop = useIsXlDesktop();
  const [mobileInspectorMounted, setMobileInspectorMounted] = useState(false);
  const { sessionId: rawSessionId } = useParams<{ sessionId?: string }>();
  const sessionId = rawSessionId ? decodeURIComponent(rawSessionId) : undefined;
  const location = useLocation();
  const navigate = useNavigate();
  const isExplicitNew = Boolean((location.state as { isNew?: boolean } | null)?.isNew);

  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const rightPanelOpen = useUiStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);
  const rightPanelTab = useUiStore((s) => s.rightPanelTab);
  const setRightPanelTab = useUiStore((s) => s.setRightPanelTab);

  useEffect(() => {
    if (rightPanelOpen && !isXlDesktop && !mobileInspectorMounted) {
      setMobileInspectorMounted(true);
    }
  }, [rightPanelOpen, isXlDesktop, mobileInspectorMounted]);

  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState('');
  const [stopping, setStopping] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIdx, setFindIdx] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);
  const [inspectorDragging, setInspectorDragging] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [pendingSideQuestion, setPendingSideQuestion] = useState<string | null>(null);

  const {
    data: sessions = [],
    isFetched: sessionsFetched,
    isPlaceholderData: sessionsPlaceholder,
  } = useSessions(activeProfile, { limit: 100 });
  const { data: profiles = [] } = useProfiles();
  const { data: serverMessages = [], isLoading: messagesLoading } = useSessionMessages(sessionId, activeProfile);

  // When landing on `/` or `/chat` (without clicking "+ 新建会话"), automatically open the active Bot's latest session!
  // Uses cached snapshot immediately at 0ms if available, without waiting for first network fetch!
  useEffect(() => {
    if (sessionId || isExplicitNew || (!sessionsFetched && sessions.length === 0) || sessionsPlaceholder) return;
    const latest = pickLatestSession(sessions);
    if (latest) {
      navigate(`/chat/${encodeURIComponent(latest.id)}`, { replace: true });
    }
  }, [sessionId, isExplicitNew, sessionsFetched, sessionsPlaceholder, sessions, navigate]);

  const liveTurn = useChatStore((s) => (sessionId ? s.liveTurns[sessionId] : undefined));
  const optimistic = useChatStore((s) => (sessionId ? s.optimisticMessages[sessionId] ?? EMPTY_MESSAGES : EMPTY_MESSAGES));
  const realtimeUsage = useChatStore((s) => (sessionId ? s.sessionUsage[sessionId] : undefined));
  const sessionSubagents = useChatStore((s) => (sessionId ? s.subagents[sessionId] ?? EMPTY_SUBAGENTS : EMPTY_SUBAGENTS));
  const sessionPluginCards = useChatStore((s) => (sessionId ? s.pluginCards[sessionId] : undefined));
  const dismissPluginCard = useChatStore((s) => s.dismissPluginCard);
  const allApprovals = useChatStore((s) => s.approvals);
  const resolveApproval = useChatStore((s) => s.resolveApproval);
  const addOptimistic = useChatStore((s) => s.addOptimisticUserMessage);
  const removeOptimistic = useChatStore((s) => s.removeOptimisticMessage);
  const beginStreamingTurn = useChatStore((s) => s.beginStreamingTurn);
  const dismissLiveTurn = useChatStore((s) => s.dismissLiveTurn);
  const rightPanelWidth = useUiStore((s) => s.rightPanelWidth);

  const currentSession = useMemo(() => sessions.find((s) => s.id === sessionId), [sessions, sessionId]);
  const effectiveProfile = currentSession?.profile_name || currentSession?.profile || activeProfile;
  const profileObj = profiles.find((p) => p.name === effectiveProfile);
  const botDisplayName = getProfileDisplayName(profileObj, effectiveProfile);
  const { data: botDeliveries = [] } = useBotDeliveries(effectiveProfile, Boolean(sessionId));

  // Clear sidebar unread badge once the user views this Bot
  useEffect(() => {
    useChatStore.getState().clearProfileUnread(effectiveProfile);
  }, [effectiveProfile, sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    void wsPool
      .resumeSession(sessionId, effectiveProfile, true)
      .then((snap) => {
        if (cancelled || !snap) return;
        // Sync running state on resume so the Stop button appears immediately if this session is already running!
        if (snap.running) {
          useChatStore.getState().beginStreamingTurn(sessionId);
        } else {
          const cur = useChatStore.getState().liveTurns[sessionId];
          if (cur && cur.status === 'streaming' && !cur.text && cur.tools.length === 0) {
            useChatStore.getState().dismissLiveTurn(sessionId);
          }
        }
        if (snap.usage) {
          const patch = extractSessionUsagePatch(snap.usage as Record<string, any>);
          if (Object.keys(patch).length > 0) {
            useChatStore.getState().setSessionUsage(sessionId, patch);
          }
        }
        // Also query authoritative session.stats & Hermes 1.0.0 session.context_breakdown (for live Prompt Cache TTL on reopened chats!)
        void wsPool
          .getSessionStats(sessionId, effectiveProfile)
          .then((stats) => {
            if (cancelled || !stats) return;
            const patch = extractSessionUsagePatch(stats);
            if (Object.keys(patch).length > 0) {
              useChatStore.getState().setSessionUsage(sessionId, patch);
            }
          })
          .catch(() => undefined);
        void wsPool
          .getSessionContextBreakdown(sessionId, effectiveProfile)
          .then((bd) => {
            if (cancelled || !bd) return;
            const patch = extractSessionUsagePatch(bd as Record<string, any>);
            if (Object.keys(patch).length > 0) {
              useChatStore.getState().setSessionUsage(sessionId, patch);
            }
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sessionId, effectiveProfile]);

  const allMessages = useMemo(() => {
    if (!sessionId) return EMPTY_MESSAGES;
    if (optimistic.length === 0) return serverMessages;
    const lastServer = serverMessages[serverMessages.length - 1];
    const lastServerText = lastServer ? extractMessageText(lastServer.content).trim() : '';
    const extra = optimistic.filter((o) => extractMessageText(o.content).trim() !== lastServerText);
    return [...serverMessages, ...extra];
  }, [sessionId, serverMessages, optimistic]);

  // Authoritative single-window context occupancy (falls back to transcript char estimate for cold SQLite history;
  // NEVER falls back to session-cumulative billing tokens like session.input_tokens + session.output_tokens!)
  const { contextUsedTokens, contextTokensEstimated } = useMemo(() => {
    if (realtimeUsage && realtimeUsage.contextTokens > 0) {
      return {
        contextUsedTokens: realtimeUsage.contextTokens,
        contextTokensEstimated: Boolean(realtimeUsage.contextEstimated),
      };
    }
    if (allMessages.length === 0) {
      return { contextUsedTokens: 0, contextTokensEstimated: false };
    }
    let chars = 0;
    for (const m of allMessages) {
      chars += extractMessageText(m.content).length;
      if (m.reasoning) chars += Math.min(m.reasoning.length, 4000);
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          const rawArgs = tc.function?.arguments ?? tc.args;
          if (typeof rawArgs === 'string') chars += rawArgs.length;
          else if (rawArgs) chars += JSON.stringify(rawArgs).length;
        }
      }
    }
    // Mixed CJK + code average (~3 chars/token) + ~4k system/tool schema baseline
    const est = chars > 0 ? Math.round(chars / 3) + 4_000 : 0;
    return { contextUsedTokens: est, contextTokensEstimated: est > 0 };
  }, [realtimeUsage, allMessages]);

  const groupedEntries = useMemo(() => groupConversationMessages(allMessages), [allMessages]);

  const userTurnAnchors = useMemo(
    () =>
      groupedEntries
        .filter((e) => e.role === 'user')
        .map((e, idx) => ({
          domId: e.domId,
          preview: extractMessageText(e.msg.content).replace(/\s+/g, ' ').trim().slice(0, 60) || `第 ${idx + 1} 轮`,
        })),
    [groupedEntries],
  );

  const totalToolCalls = useMemo(() => {
    let count = 0;
    for (const e of groupedEntries) count += e.tools.length;
    if (liveTurn?.tools?.length) count += liveTurn.tools.length;
    return count;
  }, [groupedEntries, liveTurn?.tools?.length]);

  const {
    scrollRef,
    contentRef,
    showScrollBtn,
    unpinnedBaseCount,
    dismissedNewPill,
    setDismissedNewPill,
    pinToBottom,
    scrollHandlers,
  } = useChatAutoScroll({
    conversationKey: sessionId ? `session:${sessionId}` : `new:${effectiveProfile}`,
    isLoading: messagesLoading && allMessages.length === 0,
    itemCount: allMessages.length,
    streamSignal: liveTurn
      ? `${liveTurn.status}:${liveTurn.text.length}:${liveTurn.reasoning.length}:${liveTurn.tools.length}:${liveTurn.timeline.length}:${liveTurn.interimSegments.length}:${liveTurn.todos.length}:${liveTurn.statusText || ''}`
      : '',
  });

  const freshWhileScrolled =
    showScrollBtn && unpinnedBaseCount !== null && !dismissedNewPill
      ? Math.max(0, allMessages.length - unpinnedBaseCount) + (liveTurn?.status === 'streaming' && liveTurn.text.length > 0 ? 1 : 0)
      : 0;

  const handleSend = async (text: string, attachments: StagedAttachment[]) => {
    let targetSid = sessionId;
    const prof = effectiveProfile || 'default';

    if (!targetSid) {
      // Omit `title` so Hermes Gateway's built-in LLM auto-titler summarizes the session title on Turn 1!
      const created = await wsPool.createSession(prof);
      targetSid = created.session_id || created.id || created.stored_session_id;
      if (!targetSid) throw new Error('未能获取新会话 ID');
      navigate(`/chat/${encodeURIComponent(targetSid)}`, { replace: true });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['latest-session'] });
    }

    let finalText = text;
    const imgPreviews: string[] = [];
    const stagedImages: Array<{ path: string; mime: string }> = [];
    for (const att of attachments) {
      if (att.kind === 'image') {
        const res = await wsPool.attachImageBytes(targetSid, att.base64, att.name, prof);
        if (res?.path && res?.mime) {
          stagedImages.push({ path: res.path, mime: res.mime });
        }
        imgPreviews.push(att.dataUrl);
      } else {
        const res = await wsPool.attachFile(targetSid, att.dataUrl, att.name, prof);
        if (res?.ref_text) finalText = finalText ? `${finalText}\n${res.ref_text}` : res.ref_text;
      }
    }

    pinToBottom(false);
    const optId = addOptimistic(targetSid, finalText || '（附件）', imgPreviews);

    if (finalText.startsWith('/new')) {
      removeOptimistic(targetSid, optId);
      navigate('/chat', { state: { isNew: true } });
      return;
    }
    // Enter streaming state immediately so the Stop button appears right away (even before message.start!)
    beginStreamingTurn(targetSid);
    try {
      await wsPool.submitPrompt(targetSid, finalText || '请查看附件', prof, stagedImages);
    } catch (err) {
      removeOptimistic(targetSid, optId);
      dismissLiveTurn(targetSid);
      throw err;
    }
  };

  const handleStop = async () => {
    if (!sessionId || stopping) return;
    // Park any queued follow-ups so manually halting the turn won't immediately fire the next one
    useQueueStore.getState().setParked(`chat:${sessionId}`, true);
    setStopping(true);
    try {
      await wsPool.interruptSession(sessionId, effectiveProfile);
      toast.info('已终止当前回复');
      await queryClient.refetchQueries({ queryKey: ['session-messages', sessionId] }).catch(() => undefined);
      dismissLiveTurn(sessionId);
    } catch (e) {
      toast.error(`终止失败：${(e as Error).message}`);
    } finally {
      setStopping(false);
    }
  };

  const handleSteer = async (text: string) => {
    if (!sessionId || !text.trim()) return;
    await wsPool.steerSession(sessionId, text.trim(), effectiveProfile);
    toast.success('已插入纠偏指令，将在下一步生效');
  };

  const isStreaming = liveTurn?.status === 'streaming';

  const handleInterruptAndSend = async (text: string, attachments: StagedAttachment[]) => {
    if (!sessionId || !isStreaming) {
      await handleSend(text, attachments);
      return;
    }
    setStopping(true);
    try {
      await wsPool.interruptSession(sessionId, effectiveProfile).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 240));
      dismissLiveTurn(sessionId);
    } finally {
      setStopping(false);
    }
    await handleSend(text, attachments);
  };

  // Auto-drain per-session follow-up queue once the current turn settles
  const chatQueueKey = sessionId ? `chat:${sessionId}` : undefined;
  const chatQueuedCount = useQueueStore((s) => (chatQueueKey ? (s.queues[chatQueueKey]?.length ?? 0) : 0));
  const chatQueueParked = useQueueStore((s) => (chatQueueKey ? Boolean(s.parked[chatQueueKey]) : false));
  const drainingQueueRef = useRef(false);

  useEffect(() => {
    if (!chatQueueKey || isStreaming || stopping || chatQueueParked || chatQueuedCount === 0) return;
    if (drainingQueueRef.current) return;
    const timer = window.setTimeout(() => {
      if (drainingQueueRef.current) return;
      const store = useQueueStore.getState();
      if (store.parked[chatQueueKey]) return;
      const head = store.shift<StagedAttachment>(chatQueueKey);
      if (!head) return;
      drainingQueueRef.current = true;
      void handleSend(head.text, head.attachments)
        .catch((err) => {
          useQueueStore.getState().enqueue(chatQueueKey, head.text, head.attachments);
          useQueueStore.getState().setParked(chatQueueKey, true);
          toast.error(`队列消息发送失败：${(err as Error).message}`);
        })
        .finally(() => {
          drainingQueueRef.current = false;
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatQueueKey, isStreaming, stopping, chatQueueParked, chatQueuedCount]);

  const handleRenameSubmit = async () => {
    if (!sessionId || !renameVal.trim()) {
      setRenaming(false);
      return;
    }
    try {
      await wsPool.mutateSession(sessionId, 'rename', { title: renameVal.trim() }, effectiveProfile);
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('已重命名');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setRenaming(false);
    }
  };

  const handlePin = async () => {
    if (!sessionId) return;
    try {
      await wsPool.mutateSession(sessionId, 'pin', { pinned: !currentSession?.pinned }, effectiveProfile);
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success(currentSession?.pinned ? '已取消置顶' : '已置顶');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleBranch = async () => {
    if (!sessionId) return;
    try {
      const res: any = await wsPool.mutateSession(sessionId, 'branch', {}, effectiveProfile);
      const newSid = res?.session_id || res?.branched_session_id;
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('已创建分支会话');
      if (newSid) navigate(`/chat/${encodeURIComponent(newSid)}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleEditAndResend = async (targetMsg: SessionMessage, nextText: string) => {
    if (!sessionId || isStreaming) return;
    const trimmed = nextText.trim();
    if (!trimmed) return;
    const rawId = targetMsg.row_id ?? targetMsg.id;
    const numericId = typeof rawId === 'number' ? rawId : Number(rawId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      toast.error('该消息尚未写入持久化记录，暂时无法原地重发');
      return;
    }
    try {
      await wsPool.mutateSession(sessionId, 'rewind', { target_message_id: numericId }, effectiveProfile);
      await queryClient.refetchQueries({ queryKey: ['session-messages', sessionId] });
      await handleSend(trimmed, []);
    } catch (err) {
      toast.error(`重发失败：${(err as Error).message}`);
    }
  };

  const handleRegenerateFromIndex = async (assistantIdx: number) => {
    if (!sessionId || isStreaming) return;
    for (let i = assistantIdx - 1; i >= 0; i -= 1) {
      const candidate = groupedEntries[i];
      if (candidate.role === 'user') {
        const promptText = extractMessageText(candidate.msg.content).trim();
        if (!promptText) {
          toast.error('上一轮提问不含文本内容，无法重新生成');
          return;
        }
        await handleEditAndResend(candidate.msg, promptText);
        return;
      }
    }
    toast.error('未找到对应的上一轮用户提问');
  };

  // In-chat keyword search (⌘F / Ctrl+F)
  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    const ids: string[] = [];
    for (const entry of groupedEntries) {
      const txt = extractMessageText(entry.msg.content).toLowerCase();
      const reas = (entry.reasoning || '').toLowerCase();
      const progressStr = entry.processParts
        .filter((p) => p.kind === 'progress')
        .map((p) => p.text)
        .join(' ')
        .toLowerCase();
      const toolsStr = entry.tools
        .map((t) => `${t.name} ${t.preview || ''} ${t.result || ''}`)
        .join(' ')
        .toLowerCase();
      if (txt.includes(q) || reas.includes(q) || progressStr.includes(q) || toolsStr.includes(q)) {
        ids.push(entry.domId);
      }
    }
    return ids;
  }, [findQuery, groupedEntries]);

  const activeFindDomId = findOpen && findMatches.length > 0 ? findMatches[findIdx % findMatches.length] : null;

  useEffect(() => {
    setFindIdx(0);
  }, [findQuery, sessionId]);

  useEffect(() => {
    if (!activeFindDomId) return;
    document.getElementById(activeFindDomId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeFindDomId, findIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        // Intercept ⌘F / Ctrl+F inside ChatPage for instant in-chat search
        e.preventDefault();
        setFindOpen(true);
        requestAnimationFrame(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        });
      } else if (e.key === 'Escape' && findOpen) {
        setFindOpen(false);
        setFindQuery('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [findOpen]);

  const handleDelete = async () => {
    if (!sessionId) return;
    if (!window.confirm(`确认删除会话「${sessionTitle}」？`)) return;
    try {
      await wsPool.deleteSession(sessionId, effectiveProfile);
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['latest-session'] });
      toast.success('已删除会话');
      navigate('/chat', { state: { isNew: true } });
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const sessionTitle = currentSession?.title || currentSession?.preview || (sessionId ? sessionId : botDisplayName);
  const sessionApprovals = useMemo(
    () => (sessionId ? allApprovals.filter((a) => !a.session_id || a.session_id === sessionId) : allApprovals),
    [allApprovals, sessionId],
  );
  const activeRunningTool = useMemo(() => {
    const tools = liveTurn?.tools ?? [];
    for (let i = tools.length - 1; i >= 0; i -= 1) {
      if (tools[i].status === 'running' || tools[i].status === 'generating') return tools[i].name;
    }
    return undefined;
  }, [liveTurn?.tools]);
  const avatarState = useMemo(
    () =>
      resolveBotAvatarState({
        streaming: isStreaming,
        reasoning: liveTurn?.reasoning,
        text: liveTurn?.text,
        activeToolName: activeRunningTool,
        hasApproval: sessionApprovals.length > 0,
      }),
    [isStreaming, liveTurn?.reasoning, liveTurn?.text, activeRunningTool, sessionApprovals.length],
  );
  const hasIslandPod =
    sessionApprovals.length > 0 ||
    sessionSubagents.some((s) => s.status === 'running' || s.status === 'started') ||
    (isStreaming && Boolean(activeRunningTool));

  return (
    <div className="relative flex h-full w-full overflow-hidden">
      {/* Main Pure Chat Canvas */}
      <div className="relative flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
        {/* Floating Frosted Glass Header Pill + Dynamic Island */}
        <ChatHeaderIsland
          sessionId={sessionId}
          sessionTitle={sessionTitle}
          profileName={effectiveProfile}
          profile={profileObj}
          avatarState={avatarState}
          rightPanelOpen={rightPanelOpen}
          onToggleRightPanel={() => setRightPanelOpen(!rightPanelOpen)}
          renaming={renaming}
          renameVal={renameVal}
          onRenameValChange={setRenameVal}
          onStartRename={() => {
            setRenameVal(sessionTitle);
            setRenaming(true);
          }}
          onSubmitRename={() => void handleRenameSubmit()}
          onCancelRename={() => setRenaming(false)}
          pendingApprovals={sessionApprovals}
          onResolveApproval={(reqId, choice) => void resolveApproval(reqId, choice, effectiveProfile)}
          subagents={sessionSubagents}
          isStreaming={isStreaming}
          streamStartedAt={liveTurn?.startedAt}
          activeToolName={activeRunningTool}
          cacheWarmUntil={realtimeUsage?.cacheWarmUntil}
          cacheHitPct={realtimeUsage?.cacheHitPct ?? null}
          splitPreviewOpen={rightPanelOpen && rightPanelTab === 'preview'}
          onToggleSplitPreview={() => {
            if (rightPanelOpen && rightPanelTab === 'preview') {
              setRightPanelTab('overview');
            } else {
              setRightPanelOpen(true);
              setRightPanelTab('preview');
            }
          }}
        />

        {/* Scrollable Message Stream (flows gracefully underneath the floating glass pill) */}
        <div className="relative flex-1 min-h-0">
          <div
            ref={scrollRef}
            data-chat-scroll=""
            {...scrollHandlers}
            className={cn(
              'h-full overflow-y-auto px-3.5 sm:px-8 pb-6 transition-[padding-top] duration-200',
              hasIslandPod ? 'pt-24' : 'pt-3 lg:pt-16',
            )}
          >
            <div ref={contentRef} className="mx-auto max-w-3xl">
              {!sessionId && allMessages.length === 0 && !liveTurn ? (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25 }}
                  className="flex flex-col items-center justify-center py-20 text-center"
                >
                  <BotAvatar
                    name={effectiveProfile}
                    profile={profileObj}
                    size={58}
                    live
                    gaze
                    pokeable
                    pettable
                    className="mb-4"
                  />
                  <h2 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                    与 {botDisplayName} 开始对话
                  </h2>
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    输入消息开始，或直接点击下方快捷话题
                  </p>
                  <div className="mt-7 grid w-full max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
                    {QUICK_STARTERS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void handleSend(q, [])}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3.5 py-2.5 text-left text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </motion.div>
              ) : messagesLoading && allMessages.length === 0 ? (
                <div className="space-y-4 py-4">
                  <Skeleton className="h-14 w-2/3 ml-auto" />
                  <Skeleton className="h-24 w-4/5" />
                </div>
              ) : (
                <>
                  {groupedEntries.map((entry, idx) => {
                    const prev = idx > 0 ? groupedEntries[idx - 1] : null;
                    const showHeader = !(entry.role === 'assistant' && prev?.role === 'assistant');
                    const hasRowId = Number.isInteger(Number(entry.msg.row_id ?? entry.msg.id)) && Number(entry.msg.row_id ?? entry.msg.id) > 0;
                    return (
                      <ChatMessageItem
                        key={entry.key}
                        msg={entry.msg}
                        botName={botDisplayName}
                        profileKey={effectiveProfile}
                        sessionId={sessionId}
                        showHeader={showHeader}
                        domId={entry.domId}
                        groupedTools={entry.tools}
                        groupedReasoning={entry.reasoning}
                        processParts={entry.processParts}
                        hasFinalReply={entry.hasFinalReply}
                        highlighted={activeFindDomId === entry.domId}
                        onBranch={entry.role === 'assistant' ? () => void handleBranch() : undefined}
                        onEditResend={
                          entry.role === 'user' && !isStreaming && hasRowId
                            ? (nextText) => handleEditAndResend(entry.msg, nextText)
                            : undefined
                        }
                        onRegenerate={
                          entry.role === 'assistant' && !isStreaming
                            ? () => handleRegenerateFromIndex(idx)
                            : undefined
                        }
                      />
                    );
                  })}
                  {liveTurn && <LiveStreamingMessage turn={liveTurn} botName={botDisplayName} profileKey={effectiveProfile} />}

                  {/* Hermes 1.0.0 Inline Plugin Cards (`plugin.card` events) */}
                  {sessionPluginCards && sessionPluginCards.length > 0 && (
                    <div className="mt-4 space-y-2.5">
                      {sessionPluginCards.map((card) => (
                        <div
                          key={card.id}
                          className="rounded-2xl border border-[var(--accent-border)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-card)]"
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--accent)]">
                              <Plug className="w-3.5 h-3.5" />
                              插件卡片 · {card.pluginId}
                            </span>
                            {sessionId && (
                              <button
                                type="button"
                                onClick={() => dismissPluginCard(sessionId, card.id)}
                                className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                title="收起卡片"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <div className="text-[13px] leading-relaxed">
                            <MarkdownRenderer content={card.text} profile={effectiveProfile} sessionId={sessionId} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="h-8" />
            </div>
          </div>

          {/* Floating In-Chat Keyword Search Pill (⌘F / Ctrl+F) */}
          <AnimatePresence>
            {findOpen && (
              <motion.div
                key="chat-find-bar"
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                style={{ backgroundColor: 'var(--bg-surface)' }}
                className="absolute right-4 top-14 z-30 flex items-center gap-1.5 rounded-2xl border border-[var(--border-strong)] px-3 py-1.5 shadow-[var(--shadow-float)]"
              >
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                <input
                  ref={findInputRef}
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && findMatches.length > 0) {
                      e.preventDefault();
                      setFindIdx((i) =>
                        e.shiftKey
                          ? (i - 1 + findMatches.length) % findMatches.length
                          : (i + 1) % findMatches.length,
                      );
                    } else if (e.key === 'Escape') {
                      setFindOpen(false);
                      setFindQuery('');
                    }
                  }}
                  placeholder="搜索当前对话关键词…"
                  className="w-44 sm:w-56 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                {findQuery.trim() && (
                  <span className="text-[11px] font-mono-code text-[var(--text-muted)] tabular-nums shrink-0">
                    {findMatches.length > 0 ? `${(findIdx % findMatches.length) + 1}/${findMatches.length}` : '0/0'}
                  </span>
                )}
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={() => setFindIdx((i) => (i - 1 + findMatches.length) % findMatches.length)}
                  title="上一处 (Shift+Enter)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={() => setFindIdx((i) => (i + 1) % findMatches.length)}
                  title="下一处 (Enter)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFindOpen(false);
                    setFindQuery('');
                  }}
                  title="关闭搜索 (Esc)"
                  aria-label="关闭搜索"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Right-edge Minimal Conversation Timeline Ticks */}
          {userTurnAnchors.length > 1 && (
            <nav aria-label="对话时间线" className="hidden lg:flex absolute right-2 top-1/2 -translate-y-1/2 flex-col items-end gap-2 py-2 z-10">
              {userTurnAnchors.slice(-24).map((anchor) => (
                <button
                  key={anchor.domId}
                  type="button"
                  title={anchor.preview}
                  onClick={() => document.getElementById(anchor.domId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  className="group py-0.5 cursor-pointer"
                >
                  <span className="block h-[2px] w-2.5 rounded-full bg-[var(--border-strong)] group-hover:w-4 group-hover:bg-[var(--accent)] transition-all" />
                </button>
              ))}
            </nav>
          )}

          {/* Floating Scroll-to-Bottom or Accent New-Messages Pill (DS-Bot .bt-news) */}
          <AnimatePresence>
            {showScrollBtn && (
              freshWhileScrolled > 0 ? (
                <motion.div
                  key="new-msg-pill"
                  initial={{ opacity: 0, y: 10, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.94 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center overflow-hidden rounded-full bg-[var(--accent)] text-white shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => pinToBottom(true)}
                    className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 text-xs font-medium cursor-pointer hover:opacity-95"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                    <span>{freshWhileScrolled === 1 ? '1 条新消息' : `${freshWhileScrolled} 条新消息`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedNewPill(true)}
                    title="忽略提示"
                    aria-label="忽略提示"
                    className="inline-flex h-6 w-6 mr-1 items-center justify-center rounded-full hover:bg-white/20 transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </motion.div>
              ) : (
                <motion.button
                  key="to-bottom-pill"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  type="button"
                  onClick={() => pinToBottom(true)}
                  className="hb-glass-pill absolute bottom-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] active:scale-95 transition-transform cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  回到底部
                </motion.button>
              )
            )}
          </AnimatePresence>
        </div>

        {/* Bottom Composer */}
        <div className="relative z-30 px-3.5 sm:px-8 pt-1 pb-[calc(0.75rem+var(--safe-bottom))] sm:pb-[calc(1.25rem+var(--safe-bottom))] shrink-0">
          <div className="mx-auto max-w-3xl">
            {/* Hermes 1.0.0 "Waiting on teammates" Live Strip */}
            {botDeliveries.length > 0 && (
              <div className="mb-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3 py-2 shadow-[var(--shadow-card)]">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[var(--accent)]" />
                    等待队友响应 ({botDeliveries.length})
                  </span>
                </div>
                <div className="space-y-1">
                  {botDeliveries.slice(0, 3).map((d) => {
                    const isFailed = d.state === 'failed';
                    const isWaitingUser = d.state === 'waiting_on_you';
                    const label =
                      d.state === 'working'
                        ? '处理中'
                        : d.state === 'queued' || d.state === 'claimed'
                          ? '排队中'
                          : isWaitingUser
                            ? '等待你确认'
                            : '投递失败';
                    return (
                      <div
                        key={d.delivery_id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11.5px]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {d.state === 'working' ? (
                            <Loader2 className="w-3 h-3 text-[var(--accent)] animate-spin shrink-0" />
                          ) : (
                            <span
                              className={cn(
                                'h-2 w-2 rounded-full shrink-0',
                                isFailed ? 'bg-[var(--err)]' : isWaitingUser ? 'bg-[var(--warn)]' : 'bg-[var(--ok)]',
                              )}
                            />
                          )}
                          <span className="font-medium text-[var(--text-primary)] shrink-0">
                            @{d.target_handle || d.target}
                          </span>
                          <span
                            className={cn(
                              'rounded-md px-1.5 py-[0.5px] text-[10px] font-medium shrink-0',
                              isFailed
                                ? 'bg-[var(--err-soft)] text-[var(--err)]'
                                : isWaitingUser
                                  ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                                  : 'bg-[var(--accent-soft)] text-[var(--accent)]',
                            )}
                          >
                            {label}
                          </span>
                          <span className="truncate text-[var(--text-muted)]">{d.preview || d.error || ''}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (d.target) {
                              setActiveProfile(d.target);
                              navigate('/chat');
                            }
                          }}
                          className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[var(--accent)] hover:underline shrink-0 cursor-pointer"
                        >
                          查看
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <ApprovalBanner sessionId={sessionId} />
            <ChatComposer
              sessionId={sessionId}
              queueKey={chatQueueKey}
              streaming={isStreaming}
              stopping={stopping}
              contextUsedTokens={contextUsedTokens}
              sideOpen={sideOpen}
              onToggleSide={() => setSideOpen((v) => !v)}
              onSideAsk={(q) => {
                setSideOpen(true);
                if (q) setPendingSideQuestion(q);
              }}
              onSend={handleSend}
              onInterruptAndSend={handleInterruptAndSend}
              onSteer={handleSteer}
              onStop={() => void handleStop()}
            />
          </div>
        </div>

        {/* Non-blocking Side-Chat (/side) Drawer */}
        <SideChatDrawer
          open={sideOpen}
          onClose={() => setSideOpen(false)}
          mainSessionId={sessionId}
          profile={effectiveProfile}
          botName={botDisplayName}
          pendingQuestion={pendingSideQuestion}
          onConsumePending={() => setPendingSideQuestion(null)}
        />
      </div>

      {/* Right Collapsible & Resizable Workbench / Inspector (desktop >= xl only) */}
      {isXlDesktop && (
        <AnimatePresence initial={false}>
          {rightPanelOpen && (
            <motion.div
              key="chat-inspector-col"
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: rightPanelWidth, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={
                inspectorDragging
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 400, damping: 36 }
              }
              className="h-full shrink-0 overflow-hidden"
            >
              <ChatInspector
                sessionId={sessionId}
                session={currentSession}
                sessions={sessions}
                profile={profileObj}
                botDisplayName={botDisplayName}
                profileName={effectiveProfile}
                messages={allMessages}
                userTurnAnchors={userTurnAnchors}
                totalToolCalls={totalToolCalls}
                contextTokens={contextUsedTokens}
                contextTokensEstimated={contextTokensEstimated}
                isStreaming={isStreaming}
                avatarState={avatarState}
                onResizingChange={setInspectorDragging}
                onSelectSession={(sid) => navigate(`/chat/${encodeURIComponent(sid)}`)}
                onNewSession={() => navigate('/chat', { state: { isNew: true } })}
                onPin={sessionId ? () => void handlePin() : undefined}
                onBranch={sessionId ? () => void handleBranch() : undefined}
                onDelete={sessionId ? () => void handleDelete() : undefined}
                onOpenSearch={() => {
                  setFindOpen(true);
                  requestAnimationFrame(() => {
                    findInputRef.current?.focus();
                    findInputRef.current?.select();
                  });
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Mobile / Tablet Pure-GPU Slide-Over Inspector Drawer (< xl, keeps alive after first open!) */}
      {!isXlDesktop && (
        <div
          data-open={rightPanelOpen ? 'true' : 'false'}
          aria-hidden={!rightPanelOpen}
          className="hb-drawer-backdrop xl:hidden"
        >
          <div onClick={() => setRightPanelOpen(false)} className="hb-drawer-scrim" />
          <div className="hb-drawer-panel-right overflow-hidden safe-area-y">
            {mobileInspectorMounted && (
              <ChatInspector
                mobileSheet
                sessionId={sessionId}
                session={currentSession}
                sessions={sessions}
                profile={profileObj}
                botDisplayName={botDisplayName}
                profileName={effectiveProfile}
                messages={allMessages}
                userTurnAnchors={userTurnAnchors}
                totalToolCalls={totalToolCalls}
                contextTokens={contextUsedTokens}
                contextTokensEstimated={contextTokensEstimated}
                isStreaming={isStreaming}
                avatarState={avatarState}
                onSelectSession={(sid) => {
                  navigate(`/chat/${encodeURIComponent(sid)}`);
                  setRightPanelOpen(false);
                }}
                onNewSession={() => {
                  navigate('/chat', { state: { isNew: true } });
                  setRightPanelOpen(false);
                }}
                onPin={sessionId ? () => void handlePin() : undefined}
                onBranch={sessionId ? () => void handleBranch() : undefined}
                onDelete={sessionId ? () => void handleDelete() : undefined}
                onOpenSearch={() => {
                  setRightPanelOpen(false);
                  setFindOpen(true);
                  requestAnimationFrame(() => {
                    findInputRef.current?.focus();
                    findInputRef.current?.select();
                  });
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
