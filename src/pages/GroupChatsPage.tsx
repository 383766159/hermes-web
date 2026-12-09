import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, Download, MessagesSquare, Paperclip, Plus, Square } from 'lucide-react';
import {
  fetchLatestSessionForProfile,
  useGroupRooms,
  useProfiles,
} from '@/hooks/useGatewayQueries';
import { useChatAutoScroll } from '@/hooks/useChatAutoScroll';
import { useUiStore } from '@/stores/uiStore';
import { useAuthStore } from '@/stores/authStore';
import { useQueueStore } from '@/stores/queueStore';
import { wsPool } from '@/lib/ws';
import { formatTimeClock, uuid } from '@/lib/format';
import { computeFoldPreview, USER_FOLD_LIMIT } from '@/lib/fold';
import { getProfileDisplayName } from '@/lib/profiles';
import { BotAvatar, RoomAvatar } from '@/components/ui/BotAvatar';
import { GroupInspector, type GroupMemberInfo, type GroupTopicAnchor } from '@/components/chat/GroupInspector';
import { GroupComposer, type GroupStagedAttachment } from '@/components/chat/GroupComposer';
import { ReplyGuide } from '@/components/chat/ReplyGuide';
import type { ProfileItem } from '@/types/gateway';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorBanner, Skeleton } from '@/components/ui/EmptyState';
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer';
import { ZoomableImage } from '@/components/ui/MediaElements';
import { isNativeAndroid, saveDataUrlToNativeAndroid } from '@/lib/nativeBridge';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

interface GroupAttachmentRef {
  attachment_id: string;
  kind: 'image' | 'pdf' | 'file';
  name: string;
  size?: number;
  mime?: string;
}

const groupAttachmentDataUrlCache = new Map<string, string>();

function formatBytesShort(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function GroupAttachmentCard({
  roomId,
  eventId,
  att,
}: {
  roomId: string;
  eventId: string;
  att: GroupAttachmentRef;
}) {
  const cacheKey = `${roomId}:${eventId}:${att.attachment_id}`;
  const [src, setSrc] = useState<string | null>(() => groupAttachmentDataUrlCache.get(cacheKey) ?? null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (att.kind !== 'image' || src || !roomId || !eventId || !att.attachment_id) return;
    let cancelled = false;
    void wsPool
      .downloadGroupAttachment(roomId, att.attachment_id, eventId)
      .then((res) => {
        if (cancelled || !res?.data_base64) return;
        const url = `data:${res.mime || att.mime || 'image/png'};base64,${res.data_base64}`;
        groupAttachmentDataUrlCache.set(cacheKey, url);
        setSrc(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [att.attachment_id, att.kind, att.mime, cacheKey, eventId, roomId, src]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      let url = groupAttachmentDataUrlCache.get(cacheKey) ?? src;
      if (!url) {
        const res = await wsPool.downloadGroupAttachment(roomId, att.attachment_id, eventId);
        if (!res?.data_base64) throw new Error('附件内容为空');
        url = `data:${res.mime || att.mime || 'application/octet-stream'};base64,${res.data_base64}`;
        groupAttachmentDataUrlCache.set(cacheKey, url);
      }
      if (isNativeAndroid()) {
        const saved = saveDataUrlToNativeAndroid(url, att.name || 'attachment', att.mime || 'application/octet-stream');
        if (saved.ok) {
          toast.success(`已保存至下载目录：${saved.path || att.name}`);
          return;
        }
        throw new Error(saved.error || '保存失败');
      }
      const a = document.createElement('a');
      a.href = url;
      a.download = att.name || 'attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      toast.error(`下载附件失败：${(err as Error).message}`);
    } finally {
      setDownloading(false);
    }
  };

  if (att.kind === 'image') {
    return src ? (
      <ZoomableImage
        src={src}
        alt={att.name}
        filename={att.name}
        maxHeightClass="max-h-56"
        maxWidthClass="max-w-[260px]"
        className="my-0"
      />
    ) : (
      <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
        <Paperclip className="w-3.5 h-3.5 shrink-0" />
        <span className="max-w-[160px] truncate">{att.name}</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleDownload()}
      disabled={downloading}
      title={`下载 ${att.name}`}
      className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
    >
      <Paperclip className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
      <span className="max-w-[180px] truncate font-medium">{att.name}</span>
      {att.size ? <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums">{formatBytesShort(att.size)}</span> : null}
      <Download className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
    </button>
  );
}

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

function GroupMemberMessage({
  roomId,
  eventId,
  speakerName,
  avatarName,
  profile,
  turn,
  ts,
  body,
  attachments,
}: {
  roomId: string;
  eventId: string;
  speakerName: string;
  avatarName: string;
  profile?: ProfileItem;
  turn?: unknown;
  ts?: string | number;
  body: string;
  attachments?: GroupAttachmentRef[];
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  return (
    <div ref={boxRef}>
      <div className="mb-1.5 flex items-center gap-2 text-xs">
        <BotAvatar name={avatarName} profile={profile} size={22} />
        <span className="font-semibold text-[var(--text-primary)]">{speakerName}</span>
        {turn !== undefined && <Badge tone="neutral">轮次 {String(turn)}</Badge>}
        {ts && <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{formatTimeClock(ts)}</span>}
      </div>
      <div className="pl-7 space-y-2">
        {body && <MarkdownRenderer content={body} profile={profile?.name} />}
        {attachments && attachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attachments.map((att) => (
              <GroupAttachmentCard key={att.attachment_id} roomId={roomId} eventId={eventId} att={att} />
            ))}
          </div>
        )}
      </div>
      <ReplyGuide boxRef={boxRef} active />
    </div>
  );
}

export function GroupChatsPage() {
  const { roomId: rawRoomId } = useParams<{ roomId?: string }>();
  const navigate = useNavigate();
  const paramId = rawRoomId ? decodeURIComponent(rawRoomId) : null;

  const connected = useAuthStore((s) => Boolean(s.connection));
  const rightPanelOpen = useUiStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);
  const rightPanelWidth = useUiStore((s) => s.rightPanelWidth);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const setCreateGroupOpen = useUiStore((s) => s.setCreateGroupOpen);

  const { data: rooms = [] } = useGroupRooms();
  const { data: profiles = [] } = useProfiles();
  const activeId = paramId || rooms[0]?.room_id || rooms[0]?.id || null;
  const activeRoom = rooms.find((r) => (r.room_id || r.id) === activeId);

  const [expandedUserMsgs, setExpandedUserMsgs] = useState<Record<string, boolean>>({});
  const [pendingMention, setPendingMention] = useState<{ id: number; handle: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [inspectorDragging, setInspectorDragging] = useState(false);

  const {
    data: roomState,
    refetch: refetchState,
    isFetching: stateFetching,
  } = useQuery({
    queryKey: ['group-state', activeId],
    queryFn: () => wsPool.getGroupState(activeId!),
    enabled: connected && Boolean(activeId),
    staleTime: 10_000,
    refetchInterval: (q) => {
      const ds = (q.state.data as any)?.driver_status;
      const p = String(ds?.state ?? ds?.status ?? (ds?.working ? 'running' : 'idle')).toLowerCase();
      return p === 'running' || p === 'streaming' || ds?.working === true ? 2500 : false;
    },
  });

  const driver = roomState?.driver_status ?? {};
  const driverPhase = String(driver.state ?? driver.status ?? (driver.working ? 'running' : 'idle')).toLowerCase();
  const isRunning = driverPhase === 'running' || driverPhase === 'streaming' || driver.working === true;

  const {
    data: events = [],
    isLoading: logLoading,
    isError: logIsError,
    error: logError,
    refetch: refetchLog,
    isFetching: logFetching,
  } = useQuery({
    queryKey: ['group-log', activeId],
    queryFn: () => wsPool.getGroupLogAll(activeId!),
    enabled: connected && Boolean(activeId),
    staleTime: 10_000,
    refetchInterval: isRunning ? 2500 : false,
  });

  const roomMeta: any = roomState?.room ?? activeRoom;
  const roomTitle = roomMeta?.name || roomMeta?.title || activeId || '群聊';
  const roomNotice: string | undefined = roomMeta?.description || roomMeta?.notice || roomMeta?.topic || roomState?.context?.purpose || undefined;
  const roomCwd: string | undefined = roomMeta?.cwd || undefined;
  const turnNum = driver.turn ?? roomMeta?.turn ?? roomMeta?.turn_count;

  // Match any member string/handle/name against real Bot profiles
  const findProfile = useMemo(() => {
    const byKey = new Map<string, (typeof profiles)[number]>();
    for (const p of profiles) {
      byKey.set(p.name.toLowerCase(), p);
      if (p.handle) byKey.set(p.handle.toLowerCase(), p);
      const disp = getProfileDisplayName(p).toLowerCase();
      if (disp) byKey.set(disp, p);
    }
    return (candidates: Array<string | undefined | null>) => {
      for (const c of candidates) {
        if (!c) continue;
        const found = byKey.get(c.trim().toLowerCase());
        if (found) return found;
      }
      return undefined;
    };
  }, [profiles]);

  const visibleEvents = useMemo(
    () =>
      events.filter((e: any) => {
        const body = e?.text ?? e?.content ?? e?.payload?.text ?? e?.body ?? '';
        const atts = e?.payload?.attachments ?? e?.attachments ?? [];
        const hasText = typeof body === 'string' && body.trim().length > 0;
        const hasAtts = Array.isArray(atts) && atts.length > 0;
        return hasText || hasAtts;
      }),
    [events],
  );

  // Per-member message counts & user prompt topic outline
  const { memberCounts, topicAnchors } = useMemo(() => {
    const counts = new Map<string, number>();
    const anchors: GroupTopicAnchor[] = [];
    visibleEvents.forEach((m: any, idx: number) => {
      const rawAuthor =
        m.actor?.profile ||
        m.actor?.handle ||
        m.actor?.display_name ||
        m.profile ||
        m.author_handle ||
        m.sender_handle ||
        m.member_handle ||
        m.author ||
        m.sender ||
        m.member_id ||
        '';
      const isUser = rawAuthor === '你' || rawAuthor === 'message.user' || m.kind === 'message.user';
      if (isUser) {
        const body = String(m.text ?? m.content ?? m.payload?.text ?? m.body ?? '')
          .replace(/\s+/g, ' ')
          .trim();
        anchors.push({
          domId: `grp-msg-${idx}`,
          preview: body.slice(0, 60) || `发言 #${anchors.length + 1}`,
        });
      } else if (rawAuthor) {
        const key = String(rawAuthor).toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    });
    return { memberCounts: counts, topicAnchors: anchors };
  }, [visibleEvents]);

  const members: GroupMemberInfo[] = useMemo(() => {
    const raw = roomMeta?.members ?? roomMeta?.participants ?? [];
    if (!Array.isArray(raw)) return [];
    return raw.map((m: any, i: number) => {
      if (typeof m === 'string') {
        const prof = findProfile([m]);
        const key = prof?.name || m;
        const count =
          (memberCounts.get(m.toLowerCase()) ?? 0) +
          (prof && prof.name.toLowerCase() !== m.toLowerCase() ? memberCounts.get(prof.name.toLowerCase()) ?? 0 : 0);
        return {
          key,
          label: prof ? getProfileDisplayName(prof) : m,
          handle: prof?.handle || m,
          profile: prof,
          messageCount: count,
        };
      }
      const prof = findProfile([m.profile, m.handle, m.name, m.display_name]);
      const key = prof?.name || m.profile || m.handle || m.name || `member-${i}`;
      const handle = m.handle || m.profile || prof?.handle || undefined;
      const label = prof
        ? getProfileDisplayName(prof)
        : m.display_name || m.name || m.profile || m.handle || '智能体';
      const countKeys = new Set(
        [m.profile, m.handle, m.name, m.display_name, prof?.name]
          .filter(Boolean)
          .map((s) => String(s).toLowerCase()),
      );
      let count = 0;
      for (const ck of countKeys) count += memberCounts.get(ck) ?? 0;
      return {
        key,
        label,
        handle,
        role: m.role && m.role !== 'member' ? String(m.role) : undefined,
        profile: prof,
        messageCount: count,
      };
    });
  }, [roomMeta?.members, roomMeta?.participants, findProfile, memberCounts]);

  const memberAvatarKeys = useMemo(() => members.map((m) => m.key), [members]);

  const { scrollRef, contentRef, showScrollBtn, pinToBottom, scrollHandlers } = useChatAutoScroll({
    conversationKey: `group:${activeId || 'none'}`,
    isLoading: logLoading,
    itemCount: visibleEvents.length,
    streamSignal: isRunning ? `running:${visibleEvents.length}` : '',
  });

  const handleSendGroupMessage = async (mergedText: string, stagedAttachments: GroupStagedAttachment[]) => {
    if (!activeId || (!mergedText && stagedAttachments.length === 0) || sending) return;
    pinToBottom(false);
    setSending(true);
    try {
      const manifest: Array<{
        attachment_id: string;
        kind: 'image' | 'pdf' | 'file';
        name: string;
        size: number;
        mime: string;
      }> = [];
      for (const att of stagedAttachments) {
        const uploaded = await wsPool.uploadGroupAttachment({
          room_id: activeId,
          upload_id: uuid(),
          kind: att.kind,
          name: att.name,
          mime: att.mime,
          data_base64: att.base64,
        });
        manifest.push({
          attachment_id: uploaded.attachment_id,
          kind: uploaded.kind,
          name: uploaded.name,
          size: uploaded.size,
          mime: uploaded.mime,
        });
      }

      await wsPool.sendGroupMessage({
        room_id: activeId,
        event_id: uuid(),
        payload: {
          thread_id: uuid(),
          text: mergedText,
          ...(manifest.length > 0 ? { attachments: manifest } : {}),
        },
      });
      void refetchLog();
      void refetchState();
    } finally {
      setSending(false);
    }
  };

  const handleStopGroup = async () => {
    if (!activeId) return;
    useQueueStore.getState().setParked(`group:${activeId}`, true);
    try {
      await wsPool.stopGroup(activeId);
      void refetchState();
      toast.info('已请求停止当前轮次');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleInterruptAndSendGroup = async (mergedText: string, stagedAttachments: GroupStagedAttachment[]) => {
    if (!activeId) return;
    if (isRunning) {
      await wsPool.stopGroup(activeId).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 280));
    }
    await handleSendGroupMessage(mergedText, stagedAttachments);
  };

  const groupQueueKey = activeId ? `group:${activeId}` : undefined;
  const groupQueuedCount = useQueueStore((s) => (groupQueueKey ? (s.queues[groupQueueKey]?.length ?? 0) : 0));
  const groupQueueParked = useQueueStore((s) => (groupQueueKey ? Boolean(s.parked[groupQueueKey]) : false));
  const drainingGroupQueueRef = useRef(false);

  useEffect(() => {
    if (!groupQueueKey || isRunning || sending || groupQueueParked || groupQueuedCount === 0) return;
    if (drainingGroupQueueRef.current) return;
    const timer = window.setTimeout(() => {
      if (drainingGroupQueueRef.current) return;
      const store = useQueueStore.getState();
      if (store.parked[groupQueueKey]) return;
      const head = store.shift<GroupStagedAttachment>(groupQueueKey);
      if (!head) return;
      drainingGroupQueueRef.current = true;
      void handleSendGroupMessage(head.text, head.attachments)
        .catch((err) => {
          useQueueStore.getState().enqueue(groupQueueKey, head.text, head.attachments);
          useQueueStore.getState().setParked(groupQueueKey, true);
          toast.error(`群聊队列发送失败：${(err as Error).message}`);
        })
        .finally(() => {
          drainingGroupQueueRef.current = false;
        });
    }, 220);
    return () => {
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupQueueKey, isRunning, sending, groupQueueParked, groupQueuedCount]);

  const handleMentionMember = (handle: string) => {
    setPendingMention({ id: Date.now(), handle });
  };

  const handleOpenBotChat = async (profName: string) => {
    setActiveProfile(profName);
    try {
      const latest = await fetchLatestSessionForProfile(profName);
      if (latest) {
        navigate(`/chat/${encodeURIComponent(latest.id)}`);
        return;
      }
    } catch {
      // fall through
    }
    navigate('/chat', { state: { isNew: true } });
  };

  if (!activeId) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg-canvas)]">
        <EmptyState
          icon={<MessagesSquare className="w-5 h-5" />}
          title="暂无群聊房间"
          description="创建多智能体群聊房间，让不同角色的机器人一起协同讨论与分工。"
          action={
            <Button variant="primary" size="sm" onClick={() => setCreateGroupOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> 新建群聊
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* Main Group Stream */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Floating Frosted Glass Header Pill + Live Group Island (unified with ChatPage!) */}
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 z-20 flex-col items-center px-3 sm:px-4 pt-2.5',
            isRunning ? 'flex' : 'hidden lg:flex',
          )}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-16 -z-10"
            style={{
              background:
                'linear-gradient(to bottom, var(--bg-canvas) 22%, transparent 100%)',
            }}
          />

          <div
            data-chat-header-island=""
            className={cn(
              'pointer-events-auto relative flex flex-col items-center max-w-full transition-all duration-200',
              isRunning
                ? 'hb-island-shell w-[min(380px,calc(100vw-24px))] rounded-[22px] overflow-hidden'
                : 'max-w-[min(420px,calc(100%-24px))]',
            )}
          >
            <button
              type="button"
              onClick={() => setRightPanelOpen(!rightPanelOpen)}
              aria-expanded={rightPanelOpen}
              title={rightPanelOpen ? '收起群聊工作台' : '展开群聊工作台'}
              className={cn(
                'hb-pill-trigger group flex h-10 max-w-full min-w-0 items-center gap-2 pl-2 pr-3 transition-transform active:scale-[0.97] cursor-pointer',
                isRunning
                  ? 'w-full justify-between px-3'
                  : 'hb-glass-pill rounded-full hover:bg-[var(--bg-surface)]',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <RoomAvatar members={memberAvatarKeys} fallbackName={roomTitle} size={24} />
                <span className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">{roomTitle}</span>
                {!isRunning && members.length > 0 && (
                  <span className="rounded-full bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
                    {members.length}
                  </span>
                )}
              </span>
              <span
                className="hb-pill-go hidden xl:inline-flex items-center justify-center overflow-hidden text-[var(--text-muted)] shrink-0"
                aria-hidden="true"
              >
                <GoArrow />
              </span>
            </button>

            {isRunning && (
              <div className="flex w-full items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-1.5 text-[11.5px]">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 rounded-full bg-[var(--ok)] animate-pulse shrink-0" />
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    多智能体讨论中{turnNum !== undefined ? ` · 第 ${turnNum} 轮` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleStopGroup()}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--err-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--err)] hover:opacity-90 cursor-pointer shrink-0"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  停止
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Message Stream */}
        <div className="relative flex-1 min-h-0">
          <div
            ref={scrollRef}
            data-chat-scroll=""
            {...scrollHandlers}
            className={cn(
              'h-full overflow-y-auto px-3.5 sm:px-10 pb-6 transition-[padding-top] duration-200',
              isRunning ? 'pt-24' : 'pt-3 lg:pt-16',
            )}
          >
            <div ref={contentRef}>
              {logLoading ? (
                <div className="space-y-4 max-w-3xl mx-auto">
                  <Skeleton className="h-20 w-full" />
                  <Skeleton className="h-20 w-full" />
                </div>
              ) : logIsError ? (
                <div className="max-w-3xl mx-auto pt-4">
                  <ErrorBanner
                    message={`加载群聊记录失败：${(logError as Error)?.message || '请稍后重试'}`}
                    onRetry={() => {
                      void refetchLog();
                      void refetchState();
                    }}
                  />
                </div>
              ) : visibleEvents.length === 0 ? (
                <EmptyState
                  icon={<MessagesSquare className="w-5 h-5" />}
                  title="暂无群聊消息"
                  description="在下方输入消息启动多智能体讨论。"
                />
              ) : (
                <div className="max-w-3xl mx-auto space-y-5">
              {visibleEvents.map((m: any, idx: number) => {
                const rawAuthor =
                  m.actor?.display_name ||
                  m.actor?.handle ||
                  m.actor?.profile ||
                  m.author_handle ||
                  m.author_name ||
                  m.sender_handle ||
                  m.member_handle ||
                  m.author ||
                  m.sender ||
                  m.profile ||
                  m.member_id ||
                  (m.kind === 'message.user' ? '你' : '智能体');
                const author =
                  rawAuthor === 'message.user' ? '你' : rawAuthor === 'message.member' ? '智能体' : String(rawAuthor);
                const isUser = author === '你' || m.kind === 'message.user';
                const body = m.text ?? m.content ?? m.payload?.text ?? m.body ?? '';
                const rawAtts = m.payload?.attachments ?? m.attachments ?? [];
                const msgAtts: GroupAttachmentRef[] = Array.isArray(rawAtts) ? rawAtts : [];
                const eventIdStr = String(m.event_id ?? m.id ?? idx);
                const ts = m.created_at ?? m.timestamp ?? m.ts;
                const turn = m.turn ?? m.turn_index;
                const matchedProf = !isUser
                  ? findProfile([m.actor?.profile, m.actor?.handle, m.profile, m.author_handle, m.sender_handle, author])
                  : undefined;

                if (isUser) {
                  const msgKey = eventIdStr;
                  const bodyStr = String(body);
                  const fold = computeFoldPreview(bodyStr, USER_FOLD_LIMIT, false);
                  const isFolded = Boolean(fold && !expandedUserMsgs[msgKey]);
                  return (
                    <div key={msgKey} id={`grp-msg-${idx}`} className="flex flex-col items-end gap-1.5">
                      {msgAtts.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-2 max-w-[80%]">
                          {msgAtts.map((att) => (
                            <GroupAttachmentCard key={att.attachment_id} roomId={activeId} eventId={eventIdStr} att={att} />
                          ))}
                        </div>
                      )}
                      {bodyStr.trim().length > 0 && (
                        <div
                          className="max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed border border-[var(--bubble-user-border)] [overflow-wrap:anywhere]"
                          style={{
                            background: 'var(--bubble-user)',
                            color: 'var(--bubble-user-text, var(--text-primary))',
                          }}
                        >
                          <div className={cn('whitespace-pre-wrap', isFolded && 'hb-fold-fade')}>
                            {isFolded && fold ? fold.preview : bodyStr}
                          </div>
                          {fold && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedUserMsgs((prev) => ({ ...prev, [msgKey]: !prev[msgKey] }))
                              }
                              className="mt-1.5 text-xs font-medium opacity-75 hover:opacity-100 cursor-pointer"
                            >
                              {expandedUserMsgs[msgKey]
                                ? '收起长消息'
                                : `展开全部（${fold.totalLines} 行 · ${fold.totalChars.toLocaleString()} 字）`}
                            </button>
                          )}
                        </div>
                      )}
                      {ts && (
                        <span className="text-[10.5px] tabular-nums text-[var(--text-muted)]">
                          {formatTimeClock(ts)}
                        </span>
                      )}
                    </div>
                  );
                }

                const speakerName = matchedProf ? getProfileDisplayName(matchedProf) : author;
                return (
                  <GroupMemberMessage
                    key={eventIdStr}
                    roomId={activeId}
                    eventId={eventIdStr}
                    speakerName={speakerName}
                    avatarName={matchedProf?.name || author}
                    profile={matchedProf}
                    turn={turn}
                    ts={ts}
                    body={String(body)}
                    attachments={msgAtts}
                  />
                );
              })}
            </div>
          )}
            </div>
          </div>

          <AnimatePresence>
            {showScrollBtn && (
              <motion.button
                key="group-to-bottom-pill"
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
            )}
          </AnimatePresence>
        </div>

        {/* Unified Floating Frosted Glass Composer (1:1 aligned with Bot ChatComposer!) */}
        <div className="relative z-30 px-3.5 sm:px-8 pt-2 pb-[calc(0.75rem+var(--safe-bottom))] sm:pb-[calc(1.25rem+var(--safe-bottom))] shrink-0">
          <div className="max-w-3xl mx-auto">
            <GroupComposer
              queueKey={groupQueueKey}
              members={members}
              memberAvatarKeys={memberAvatarKeys}
              isRunning={isRunning}
              sending={sending}
              pendingMention={pendingMention}
              onConsumePendingMention={() => setPendingMention(null)}
              onSend={handleSendGroupMessage}
              onInterruptAndSend={handleInterruptAndSendGroup}
              onStop={() => void handleStopGroup()}
            />
          </div>
        </div>
      </div>

      {/* Right Collapsible & Resizable Group Workbench (matches ChatInspector!) */}
      <AnimatePresence initial={false}>
        {rightPanelOpen && (
          <motion.div
            key="group-inspector-col"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: rightPanelWidth, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={
              inspectorDragging
                ? { duration: 0 }
                : { type: 'spring', stiffness: 400, damping: 36 }
            }
            className="hidden xl:block h-full shrink-0 overflow-hidden"
          >
            <GroupInspector
              roomId={activeId}
              roomTitle={roomTitle}
              roomNotice={roomNotice}
              roomCwd={roomCwd}
              driverPhase={driverPhase}
              isRunning={isRunning}
              turnNum={turnNum}
              members={members}
              rooms={rooms}
              visibleEvents={visibleEvents}
              topicAnchors={topicAnchors}
              isRefreshing={stateFetching || logFetching}
              onRefresh={() => {
                void refetchLog();
                void refetchState();
              }}
              onStop={() => void handleStopGroup()}
              onMentionMember={handleMentionMember}
              onOpenBotChat={(profName) => void handleOpenBotChat(profName)}
              onSelectRoom={(id) => navigate(`/groups/${encodeURIComponent(id)}`)}
              onResizingChange={setInspectorDragging}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile / Tablet Slide-Over Group Inspector (< xl) */}
      <AnimatePresence>
        {rightPanelOpen && (
          <motion.div
            key="group-inspector-mobile-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setRightPanelOpen(false);
            }}
            className="fixed inset-0 z-40 flex justify-end bg-black/40 xl:hidden"
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="h-full w-[86vw] max-w-[360px] bg-[var(--bg-sidebar)] shadow-2xl overflow-hidden safe-area-y"
            >
              <GroupInspector
                mobileSheet
                roomId={activeId}
                roomTitle={roomTitle}
                roomNotice={roomNotice}
                roomCwd={roomCwd}
                driverPhase={driverPhase}
                isRunning={isRunning}
                turnNum={turnNum}
                members={members}
                rooms={rooms}
                visibleEvents={visibleEvents}
                topicAnchors={topicAnchors}
                isRefreshing={stateFetching || logFetching}
                onRefresh={() => {
                  void refetchLog();
                  void refetchState();
                }}
                onStop={() => void handleStopGroup()}
                onMentionMember={(handle) => {
                  handleMentionMember(handle);
                  setRightPanelOpen(false);
                }}
                onOpenBotChat={(profName) => {
                  setRightPanelOpen(false);
                  void handleOpenBotChat(profName);
                }}
                onSelectRoom={(id) => {
                  navigate(`/groups/${encodeURIComponent(id)}`);
                  setRightPanelOpen(false);
                }}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
