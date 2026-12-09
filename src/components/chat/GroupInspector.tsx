import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useQuery } from '@tanstack/react-query';
import {
  AtSign,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileImage,
  Folder,
  GitBranch,
  Home,
  Link2,
  ListTree,
  Loader2,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  Search,
  Share,
  Square,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiGet } from '@/lib/api';
import { asList, formatBytes, formatRelativeTime, uuid } from '@/lib/format';
import { getProfileDisplayName } from '@/lib/profiles';
import { useGlide } from '@/lib/motion';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { useUiStore, type ChatInspectorTab } from '@/stores/uiStore';
import type { FsEntry, GroupRoomSummary, ProfileItem } from '@/types/gateway';
import { BotAvatar, MemberPile, RoomAvatar } from '@/components/ui/BotAvatar';
import { Button } from '@/components/ui/Button';
import { BinaryFilePreviewCard } from '@/components/ui/MediaElements';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/EmptyState';
import {
  DOWNLOADABLE_URL_EXT_RE,
  downloadDataOrUrl,
  downloadServerFile,
  normalizeLocalPath,
} from '@/lib/media';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

type GroupInspectorTab = 'overview' | 'workspace' | 'artifacts';

function normalizeGroupInspectorTab(tab: ChatInspectorTab): GroupInspectorTab {
  if (tab === 'workspace' || tab === 'files' || tab === 'changes') return 'workspace';
  if (tab === 'artifacts') return 'artifacts';
  return 'overview';
}

export interface GroupMemberInfo {
  key: string;
  label: string;
  handle?: string;
  role?: string;
  profile?: ProfileItem;
  messageCount: number;
}

export interface GroupTopicAnchor {
  domId: string;
  preview: string;
}

interface ExtractedArtifact {
  id: string;
  kind: 'image' | 'file' | 'url';
  target: string;
  label: string;
  sublabel: string;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

function extractArtifactsFromGroupEvents(events: any[]): ExtractedArtifact[] {
  const seen = new Set<string>();
  const items: ExtractedArtifact[] = [];

  const add = (kind: 'image' | 'file' | 'url', target: string) => {
    const clean =
      kind === 'url'
        ? target.trim().replace(/[.,;:!?)'"\]】）》。，！？；：]+$/, '')
        : normalizeLocalPath(target);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    if (kind === 'url') {
      let label = clean;
      let sublabel = clean;
      try {
        const u = new URL(clean);
        const pathTail = u.pathname && u.pathname !== '/' ? u.pathname : '';
        label = `${u.hostname}${pathTail}`.slice(0, 64);
        sublabel = u.hostname;
      } catch {
        // fallback
      }
      items.push({ id: clean, kind, target: clean, label, sublabel });
      return;
    }
    const parts = clean.split('/');
    const label = parts.pop() || clean;
    const sublabel = parts.join('/') || '/';
    items.push({ id: clean, kind, target: clean, label, sublabel });
  };

  for (const e of events) {
    const txt = String(e?.text ?? e?.content ?? e?.payload?.text ?? e?.body ?? '');
    if (!txt) continue;
    for (const match of txt.matchAll(/MEDIA:\s*([^\s"'`\\]+)/g)) {
      const p = normalizeLocalPath(match[1]);
      if (p) add(IMAGE_EXT_RE.test(p) ? 'image' : 'file', p);
    }
    for (const match of txt.matchAll(
      /(?:^|[\s"'`(])(\/(?:home|var|tmp|opt|etc|srv|root|Users)\/[^\s"'`<>()[\]\\，。！？；：）]+)/g,
    )) {
      const p = normalizeLocalPath(match[1]);
      if (p) add(IMAGE_EXT_RE.test(p) ? 'image' : 'file', p);
    }
    for (const match of txt.matchAll(/(https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%]+)/g)) {
      add('url', match[1]);
    }
  }
  return items.slice(0, 80);
}

function gitStatusStyle(status: string): { text: string; cls: string } {
  const s = (status || 'M').trim().toUpperCase();
  if (s.includes('?') || s.includes('A')) {
    return { text: s === '??' ? 'U' : s, cls: 'bg-[var(--ok-soft)] text-[var(--ok)]' };
  }
  if (s.includes('D')) {
    return { text: s, cls: 'bg-[var(--err-soft)] text-[var(--err)]' };
  }
  return { text: s, cls: 'bg-[var(--warn-soft)] text-[var(--warn)]' };
}

function phaseLabel(phase: string): { text: string; tone: 'ok' | 'warn' | 'neutral' } {
  const p = (phase || 'idle').toLowerCase();
  if (p === 'running' || p === 'streaming') return { text: '讨论进行中', tone: 'ok' };
  if (p.includes('cancel') || p.includes('stop')) return { text: '已停止', tone: 'warn' };
  if (p === 'idle' || p === 'ready') return { text: '空闲就绪', tone: 'neutral' };
  return { text: phase, tone: 'neutral' };
}

export function GroupInspector({
  roomId,
  roomTitle,
  roomNotice,
  roomCwd,
  driverPhase,
  isRunning,
  turnNum,
  members,
  rooms,
  visibleEvents,
  topicAnchors,
  isRefreshing,
  onRefresh,
  onStop,
  onMentionMember,
  onOpenBotChat,
  onSelectRoom,
  onResizingChange,
  mobileSheet = false,
}: {
  roomId: string;
  roomTitle: string;
  roomNotice?: string;
  roomCwd?: string;
  driverPhase: string;
  isRunning: boolean;
  turnNum?: number;
  members: GroupMemberInfo[];
  rooms: GroupRoomSummary[];
  visibleEvents: any[];
  topicAnchors: GroupTopicAnchor[];
  isRefreshing: boolean;
  onRefresh: () => void;
  onStop: () => void;
  onMentionMember: (handle: string) => void;
  onOpenBotChat: (profileName: string) => void;
  onSelectRoom: (id: string) => void;
  onResizingChange?: (dragging: boolean) => void;
  mobileSheet?: boolean;
}) {
  const rawTab = useUiStore((s) => s.rightPanelTab);
  const setRightPanelTab = useUiStore((s) => s.setRightPanelTab);
  const setOpen = useUiStore((s) => s.setRightPanelOpen);
  const panelWidth = useUiStore((s) => s.rightPanelWidth);
  const setPanelWidth = useUiStore((s) => s.setRightPanelWidth);

  const activeTab = normalizeGroupInspectorTab(rawTab);
  const setActiveTab = (tab: GroupInspectorTab) => setRightPanelTab(tab);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [outlineExpanded, setOutlineExpanded] = useState(false);
  const [artifactFilter, setArtifactFilter] = useState<'all' | 'image' | 'file' | 'url'>('all');
  const [browsePath, setBrowsePath] = useState('');
  const [fsQuery, setFsQuery] = useState('');
  const [gitOpen, setGitOpen] = useState(true);
  const [draggingResize, setDraggingResize] = useState(false);
  const [downloadingTarget, setDownloadingTarget] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<{ path: string; text?: string; dataUrl?: string; isBinary?: boolean; loading?: boolean } | null>(null);
  const [diffFile, setDiffFile] = useState<{ file: string; diff: string } | null>(null);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [draftProfiles, setDraftProfiles] = useState<string[]>([]);
  const [savingMembers, setSavingMembers] = useState(false);
  const dragStartRef = useRef<{ x: number; w: number } | null>(null);
  const { data: allProfiles = [] } = useProfiles();

  const openMemberEditor = () => {
    const currentKeys = members
      .map((m) => m.profile?.name || m.key)
      .filter((k) => allProfiles.some((p) => p.name === k));
    setDraftProfiles(currentKeys);
    setMemberModalOpen(true);
  };

  const handleSaveGroupMembers = async () => {
    if (draftProfiles.length < 2) {
      toast.error('群聊至少需要 2 位智能体成员');
      return;
    }
    setSavingMembers(true);
    try {
      const fresh = await wsPool.getGroupState(roomId);
      const rev = Number((fresh?.room as any)?.revision ?? 0);
      const memberPayload = draftProfiles.map((pName) => {
        const p = allProfiles.find((x) => x.name === pName);
        return {
          profile: pName,
          handle: pName,
          display_name: p ? getProfileDisplayName(p) : pName,
        };
      });
      await wsPool.updateGroupMembers({
        room_id: roomId,
        event_id: uuid(),
        expected_revision: rev,
        members: memberPayload,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['group-state', roomId] }),
      ]);
      onRefresh();
      setMemberModalOpen(false);
      toast.success(`已更新群聊成员（当前 ${draftProfiles.length} 位）`);
    } catch (err) {
      toast.error(`更新成员失败：${(err as Error).message}`);
    } finally {
      setSavingMembers(false);
    }
  };

  useEffect(() => {
    setBrowsePath('');
    setFsQuery('');
    setOutlineExpanded(false);
  }, [roomId]);

  useEffect(() => {
    onResizingChange?.(draggingResize);
    if (!draggingResize) return undefined;
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      setPanelWidth(start.w + (start.x - e.clientX));
    };
    const onUp = () => {
      setDraggingResize(false);
      dragStartRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingResize, setPanelWidth, onResizingChange]);

  const { data: cwdData } = useQuery({
    queryKey: ['fs-default-cwd'],
    queryFn: () => apiGet<{ cwd: string }>('/api/fs/default-cwd'),
    staleTime: 120_000,
    enabled: activeTab === 'workspace',
  });

  const effectivePath = browsePath || roomCwd || cwdData?.cwd || '/home/ubuntu';

  const {
    data: fsEntries = [],
    isLoading: fsLoading,
    isFetching: fsFetching,
    refetch: refetchFs,
  } = useQuery({
    queryKey: ['inspector-fs', effectivePath],
    queryFn: async () => {
      const res = await apiGet<{ entries?: FsEntry[] }>(`/api/fs/list?path=${encodeURIComponent(effectivePath)}`);
      return (res?.entries ?? []).sort((a, b) => {
        const ad = a.isDirectory || a.is_directory ? 1 : 0;
        const bd = b.isDirectory || b.is_directory ? 1 : 0;
        if (ad !== bd) return bd - ad;
        return a.name.localeCompare(b.name);
      });
    },
    enabled: activeTab === 'workspace' && Boolean(effectivePath),
    staleTime: 20_000,
  });

  const {
    data: gitStatus,
    isLoading: gitLoading,
    isFetching: gitFetching,
    refetch: refetchGit,
  } = useQuery({
    queryKey: ['inspector-git', effectivePath],
    queryFn: async () => {
      try {
        return await apiGet<any>(`/api/git/status?path=${encodeURIComponent(effectivePath)}`);
      } catch {
        return null;
      }
    },
    enabled: activeTab === 'workspace' && Boolean(effectivePath),
    staleTime: 15_000,
  });

  const artifacts = useMemo(() => extractArtifactsFromGroupEvents(visibleEvents), [visibleEvents]);

  const artifactCounts = useMemo(() => {
    let image = 0;
    let file = 0;
    let url = 0;
    for (const a of artifacts) {
      if (a.kind === 'image') image += 1;
      else if (a.kind === 'file') file += 1;
      else url += 1;
    }
    return { all: artifacts.length, image, file, url };
  }, [artifacts]);

  const filteredArtifacts = useMemo(() => {
    if (artifactFilter === 'all') return artifacts;
    return artifacts.filter((a) => a.kind === artifactFilter);
  }, [artifacts, artifactFilter]);

  const gitFiles = useMemo(() => {
    if (!gitStatus) return [];
    const arr = asList<any>(gitStatus.files ?? gitStatus.entries ?? gitStatus.changes ?? []);
    return arr.map((f) => ({
      path: typeof f === 'string' ? f : f.path || f.file || f.name || '',
      status: typeof f === 'string' ? 'M' : f.status || f.xy || 'M',
    }));
  }, [gitStatus]);

  const filteredFsEntries = useMemo(() => {
    const q = fsQuery.trim().toLowerCase();
    if (!q) return fsEntries;
    return fsEntries.filter((e) => e.name.toLowerCase().includes(q));
  }, [fsEntries, fsQuery]);

  const memberAvatarKeys = useMemo(() => members.map((m) => m.key), [members]);
  const indexedTopics = useMemo(
    () => topicAnchors.map((a, i) => ({ ...a, num: i + 1 })),
    [topicAnchors],
  );
  const visibleTopics = useMemo(
    () => (outlineExpanded || indexedTopics.length <= 5 ? indexedTopics : indexedTopics.slice(-5)),
    [indexedTopics, outlineExpanded],
  );

  const glide = useGlide(`${activeTab}:${gitFiles.length}:${artifacts.length}`);
  const statusInfo = phaseLabel(driverPhase);

  const handleCopyRoomId = () => {
    void navigator.clipboard.writeText(roomId).then(() => {
      setCopiedId(true);
      toast.success('已复制群聊房间 ID');
      setTimeout(() => setCopiedId(false), 1500);
    });
  };

  const handleCopyMarkdown = () => {
    if (visibleEvents.length === 0) {
      toast.info('当前暂无可复制的群聊记录');
      return;
    }
    const lines: string[] = [`# ${roomTitle}`, ''];
    for (const m of visibleEvents) {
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
        (m.kind === 'message.user' ? '我' : '智能体');
      const speaker = rawAuthor === 'message.user' || rawAuthor === '你' ? '我' : String(rawAuthor);
      const body = String(m.text ?? m.content ?? m.payload?.text ?? m.body ?? '').trim();
      if (!body) continue;
      lines.push(`**${speaker}：**\n\n${body}`, '', '---', '');
    }
    void navigator.clipboard.writeText(lines.join('\n').trim()).then(() => {
      setCopiedMarkdown(true);
      toast.success('已复制完整群聊记录为 Markdown');
      setTimeout(() => setCopiedMarkdown(false), 1600);
    });
  };

  const handleCopyText = (val: string) => {
    void navigator.clipboard.writeText(val).then(() => {
      setCopiedTarget(val);
      toast.success('已复制');
      setTimeout(() => setCopiedTarget(null), 1400);
    });
  };

  const handleDownloadTarget = async (target: string, isUrl = false) => {
    if (downloadingTarget) return;
    setDownloadingTarget(target);
    try {
      if (isUrl || target.startsWith('data:') || target.startsWith('blob:')) {
        await downloadDataOrUrl(target);
      } else {
        await downloadServerFile(target);
      }
    } catch {
      // toast handled in helper
    } finally {
      setDownloadingTarget(null);
    }
  };

  const openFilePreview = async (filePath: string) => {
    setPreviewFile({ path: filePath, loading: true });
    try {
      if (IMAGE_EXT_RE.test(filePath)) {
        const res = await apiGet<{ dataUrl?: string }>(`/api/fs/read-data-url?path=${encodeURIComponent(filePath)}`);
        setPreviewFile({ path: filePath, dataUrl: res?.dataUrl });
      } else {
        const res = await apiGet<{ text?: string; binary?: boolean }>(`/api/fs/read-text?path=${encodeURIComponent(filePath)}`);
        if (res?.binary) {
          setPreviewFile({ path: filePath, isBinary: true });
        } else {
          setPreviewFile({ path: filePath, text: res?.text ?? '' });
        }
      }
    } catch (err) {
      setPreviewFile({ path: filePath, text: `读取失败：${(err as Error).message}` });
    }
  };

  const openGitDiff = async (file: string) => {
    try {
      const res = await apiGet<{ diff?: string; patch?: string }>(
        `/api/git/file-diff?path=${encodeURIComponent(effectivePath)}&file=${encodeURIComponent(file)}`,
      );
      setDiffFile({ file, diff: res?.diff || res?.patch || '（无差异）' });
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const goParentDir = () => {
    const clean = effectivePath.replace(/\/+$/, '');
    const idx = clean.lastIndexOf('/');
    if (idx > 0) setBrowsePath(clean.slice(0, idx));
    else if (idx === 0) setBrowsePath('/');
  };

  const TABS: Array<{ id: GroupInspectorTab; label: string; count?: number; tone?: 'warn' | 'neutral' }> = [
    { id: 'overview', label: '总览' },
    { id: 'workspace', label: '工作区', count: gitFiles.length > 0 ? gitFiles.length : undefined, tone: 'warn' },
    { id: 'artifacts', label: '产物', count: artifacts.length > 0 ? artifacts.length : undefined, tone: 'neutral' },
  ];

  return (
    <aside
      style={mobileSheet ? undefined : { width: panelWidth }}
      className={cn(
        'relative flex h-full flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] shrink-0 select-none',
        mobileSheet && 'w-full',
      )}
    >
      {/* Left-edge Drag-to-Resize Grip (desktop only) */}
      {!mobileSheet && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整右侧栏宽度"
          onPointerDown={(e) => {
            e.preventDefault();
            dragStartRef.current = { x: e.clientX, w: panelWidth };
            setDraggingResize(true);
          }}
          className="group absolute left-0 top-0 bottom-0 z-30 w-2 cursor-col-resize touch-none"
        >
          <div
            className={cn(
              'h-full w-[2px] transition-colors',
              draggingResize ? 'bg-[var(--accent)]' : 'bg-transparent group-hover:bg-[var(--border-strong)]',
            )}
          />
        </div>
      )}
      {!mobileSheet && draggingResize && <div className="fixed inset-0 z-50 cursor-col-resize" />}

      {/* Top Row: Compact Inline Group Identity (when off Overview) + Tactile Round Buttons */}
      <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-1 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {activeTab !== 'overview' ? (
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              title="回到总览"
              className="flex items-center gap-2 min-w-0 rounded-full py-0.5 pr-2 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <motion.div
                layoutId="group-hero-avatar"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="shrink-0"
              >
                <RoomAvatar members={memberAvatarKeys} fallbackName={roomTitle} size={24} />
              </motion.div>
              <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">{roomTitle}</span>
            </button>
          ) : isRunning ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ok-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ok)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)] animate-pulse" />
              讨论中
            </span>
          ) : (
            <span className="text-[11px] font-medium text-[var(--text-muted)] pl-0.5">群聊工作台</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            title="刷新群聊状态与记录"
            aria-label="刷新群聊状态与记录"
            className="hb-round-btn cursor-pointer"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', isRefreshing && 'animate-spin')} />
          </button>
          <button
            type="button"
            onClick={handleCopyMarkdown}
            title="复制整段群聊记录为 Markdown"
            aria-label="复制整段群聊记录为 Markdown"
            className="hb-round-btn cursor-pointer"
          >
            {copiedMarkdown ? (
              <Check className="hb-pop-in w-3.5 h-3.5 text-[var(--ok)]" />
            ) : (
              <Share className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            title="收起工作台"
            aria-label="收起工作台"
            className="hb-round-btn cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Centered Hero Identity with Overlapping MemberPile (DS-Bot group details style) */}
      {activeTab === 'overview' && (
        <div className="flex flex-col items-center px-4 pt-2 pb-3 text-center shrink-0">
          <motion.div
            layoutId="group-hero-avatar"
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="mb-2.5"
          >
            {memberAvatarKeys.length > 0 ? (
              <MemberPile members={memberAvatarKeys} size={46} />
            ) : (
              <BotAvatar name={roomTitle} size={52} live gaze pokeable />
            )}
          </motion.div>
          <div className="max-w-full truncate text-[16px] font-semibold tracking-tight text-[var(--text-primary)] px-2">
            {roomTitle}
          </div>
          <p className="mt-0.5 max-w-[240px] truncate text-[11.5px] text-[var(--text-muted)]">
            {roomNotice || `${members.length} 位智能体协作${turnNum !== undefined ? ` · 第 ${turnNum} 轮` : ''}`}
          </p>
        </div>
      )}

      {/* Dual-Spring Elastic Segmented Tabs */}
      <div className="px-3 pb-2.5 shrink-0">
        <div
          ref={glide.box}
          role="tablist"
          aria-label="群聊工作台视图"
          className="hb-glide-box grid grid-cols-3 rounded-xl bg-[var(--bg-surface-2)] p-0.5"
        >
          <span ref={glide.thumb} className="hb-glide-thumb" aria-hidden="true" />
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  'relative z-10 flex items-center justify-center gap-1 rounded-[10px] py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                )}
              >
                <span>{t.label}</span>
                {t.count !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-[1px] text-[10px] font-medium tabular-nums leading-tight',
                      t.tone === 'warn'
                        ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                        : 'bg-[var(--bg-active)] text-[var(--text-secondary)]',
                    )}
                  >
                    {t.count > 99 ? '99+' : t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Body */}
      <div key={activeTab} className="hb-tab-reveal flex-1 min-h-0 overflow-y-auto px-3 pb-4 space-y-3 text-xs">
        {/* ======================== TAB 1: 总览 ======================== */}
        {activeTab === 'overview' && (
          <>
            {/* Card 1: Room Status & Quick Controls */}
            <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full shrink-0',
                      statusInfo.tone === 'ok'
                        ? 'bg-[var(--ok)] animate-pulse'
                        : statusInfo.tone === 'warn'
                          ? 'bg-[var(--warn)]'
                          : 'bg-[var(--text-muted)] opacity-50',
                    )}
                  />
                  <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                    {statusInfo.text}
                  </span>
                </div>
                {isRunning ? (
                  <button
                    type="button"
                    onClick={onStop}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--err-soft)] px-2 py-1 text-[11px] font-medium text-[var(--err)] hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  >
                    <Square className="w-2.5 h-2.5 fill-current" />
                    停止轮次
                  </button>
                ) : (
                  turnNum !== undefined && (
                    <span className="rounded-md bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                      轮次 {turnNum}
                    </span>
                  )
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex items-center gap-2.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {members.length} 成员
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="w-3 h-3" />
                    {visibleEvents.length} 条消息
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCopyRoomId}
                  title={`复制房间 ID (${roomId.slice(0, 14)}…)`}
                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
                >
                  {copiedId ? (
                    <Check className="hb-pop-in w-3.5 h-3.5 text-[var(--ok)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </section>

            {/* Card 2: Group Members (DS-Bot style clickable member rows + @mention shortcut) */}
            <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">参与成员</span>
                  <span className="rounded-full bg-[var(--bg-surface-2)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                    {members.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={openMemberEditor}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                >
                  <UserPlus className="w-3 h-3" />
                  增减成员
                </button>
              </div>

              {members.length === 0 ? (
                <div className="py-3 text-center text-[11px] text-[var(--text-muted)]">暂无成员信息</div>
              ) : (
                <div className="space-y-1 -mx-1 px-1">
                  {members.map((m) => {
                    const display = m.profile ? getProfileDisplayName(m.profile) : m.label;
                    const mentionTarget = m.handle || m.key || m.label;
                    const canOpenChat = Boolean(m.profile);
                    return (
                      <div
                        key={m.key}
                        className="hb-pet-target group flex items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (canOpenChat && m.profile) {
                              onOpenBotChat(m.profile.name);
                            } else {
                              onMentionMember(mentionTarget);
                            }
                          }}
                          title={canOpenChat ? `打开 ${display} 的对话` : `@${mentionTarget}`}
                          className="flex flex-1 items-center gap-2.5 min-w-0 text-left cursor-pointer"
                        >
                          <BotAvatar
                            name={m.key}
                            profile={m.profile}
                            size={28}
                            live
                            state={isRunning ? 'working' : 'idle'}
                            badge={isRunning ? 'working' : null}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                                {display}
                              </span>
                              {m.role && (
                                <span className="rounded bg-[var(--bg-surface-2)] px-1 py-[1px] text-[9.5px] font-medium text-[var(--text-muted)] shrink-0">
                                  {m.role}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)] truncate">
                              {m.handle && <span className="truncate">@{m.handle}</span>}
                              {m.messageCount > 0 && (
                                <span className="tabular-nums shrink-0">· {m.messageCount} 条发言</span>
                              )}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onMentionMember(mentionTarget)}
                          title={`在群聊中 @${mentionTarget}`}
                          aria-label={`@${mentionTarget}`}
                          className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-active)] hover:text-[var(--accent)] transition-all cursor-pointer shrink-0"
                        >
                          <AtSign className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Card 3: Group Discussion Topic Outline (User Prompts) */}
            {indexedTopics.length > 0 && (
              <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <ListTree className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">群聊目录</span>
                    <span className="rounded-full bg-[var(--bg-surface-2)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                      {indexedTopics.length}
                    </span>
                  </div>
                  {indexedTopics.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setOutlineExpanded((v) => !v)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {outlineExpanded ? '收起' : `全部 ${indexedTopics.length}`}
                    </button>
                  )}
                </div>

                <div className="space-y-0.5 max-h-48 overflow-y-auto -mx-1 px-1">
                  {visibleTopics.map((anchor) => (
                    <button
                      key={anchor.domId}
                      type="button"
                      onClick={() =>
                        document.getElementById(anchor.domId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                      }
                      title={anchor.preview}
                      className="group w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <span className="w-5 text-[10.5px] font-medium tabular-nums text-[var(--text-muted)] group-hover:text-[var(--accent)] shrink-0">
                        {String(anchor.num).padStart(2, '0')}
                      </span>
                      <span className="flex-1 truncate text-[12px] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                        {anchor.preview}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Card 4: Quick Switch Between Group Rooms + Create New Group */}
            {rooms.length > 0 && (
              <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <MessagesSquare className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">全部群聊</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => useUiStore.getState().setCreateGroupOpen(true)}
                    className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    + 新建
                  </button>
                </div>
                <div className="space-y-0.5 -mx-1 px-1">
                  {rooms.slice(0, 6).map((r) => {
                    const id = r.room_id || r.id || '';
                    const title = r.name || r.title || id;
                    const isCurrent = id === roomId;
                    const rawM = r.members ?? r.participants ?? [];
                    const mKeys = Array.isArray(rawM)
                      ? rawM.map((m) => (typeof m === 'string' ? m : m.profile || m.name || m.handle || '')).filter(Boolean)
                      : [];
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          if (!isCurrent) onSelectRoom(id);
                        }}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer',
                          isCurrent
                            ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <RoomAvatar members={mKeys} fallbackName={title} size={20} />
                          <span className={cn('truncate text-[12px]', isCurrent && 'font-medium')}>{title}</span>
                        </div>
                        <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
                          {formatRelativeTime(r.updated_at ?? r.created_at)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}

        {/* ======================== TAB 2: 工作区 (Git + Files) ======================== */}
        {activeTab === 'workspace' && (
          <>
            <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] px-2 py-1.5">
              <button
                type="button"
                onClick={goParentDir}
                title="返回上级目录"
                className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              {browsePath && (
                <button
                  type="button"
                  onClick={() => setBrowsePath('')}
                  title="回到默认目录"
                  className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                >
                  <Home className="w-3 h-3" />
                </button>
              )}
              <span title={effectivePath} className="flex-1 truncate font-mono-code text-[11px] text-[var(--text-secondary)] px-1">
                {effectivePath}
              </span>
              <button
                type="button"
                onClick={() => {
                  void refetchFs();
                  void refetchGit();
                }}
                title="刷新目录与 Git 状态"
                className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <RefreshCw className={cn('w-3 h-3', (fsFetching || gitFetching) && 'animate-spin')} />
              </button>
            </div>

            <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] overflow-hidden">
              <button
                type="button"
                onClick={() => setGitOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <GitBranch className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)] truncate">
                    {gitStatus?.branch || 'Git 状态'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {gitLoading ? (
                    <span className="text-[10.5px] text-[var(--text-muted)]">检测中…</span>
                  ) : gitFiles.length > 0 ? (
                    <span className="rounded-full bg-[var(--warn-soft)] px-1.5 py-[1px] text-[10.5px] font-medium text-[var(--warn)] tabular-nums">
                      {gitFiles.length} 变更
                    </span>
                  ) : (
                    <span className="text-[10.5px] text-[var(--text-muted)]">
                      {gitStatus?.branch ? '干净' : '无仓库'}
                    </span>
                  )}
                  {gitFiles.length > 0 && (
                    <ChevronDown className={cn('w-3.5 h-3.5 text-[var(--text-muted)] transition-transform', !gitOpen && '-rotate-90')} />
                  )}
                </div>
              </button>

              {gitOpen && gitFiles.length > 0 && (
                <div className="border-t border-[var(--border-subtle)] p-1.5 space-y-0.5 max-h-48 overflow-y-auto">
                  {gitFiles.map((f) => {
                    const badge = gitStatusStyle(f.status);
                    return (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => void openGitDiff(f.path)}
                        className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <span className="truncate font-mono-code text-[11px] text-[var(--text-primary)]">{f.path}</span>
                        <span className={cn('rounded px-1.5 py-[1px] text-[10px] font-semibold shrink-0', badge.cls)}>
                          {badge.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-2.5 space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">目录浏览</span>
                <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums">{fsEntries.length} 项</span>
              </div>

              {fsEntries.length > 10 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-[var(--text-muted)]" />
                  <input
                    value={fsQuery}
                    onChange={(e) => setFsQuery(e.target.value)}
                    placeholder="过滤文件或目录…"
                    className="h-7 w-full rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] pl-7 pr-2 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
                  />
                </div>
              )}

              {fsLoading ? (
                <div className="space-y-1.5 py-1">
                  <Skeleton className="h-7 w-full rounded-lg" />
                  <Skeleton className="h-7 w-full rounded-lg" />
                </div>
              ) : filteredFsEntries.length === 0 ? (
                <div className="py-6 text-center text-[11.5px] text-[var(--text-muted)]">
                  {fsQuery ? '没有匹配的文件' : '此目录为空'}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredFsEntries.map((entry) => {
                    const isDir = Boolean(entry.isDirectory || entry.is_directory);
                    const isImg = !isDir && IMAGE_EXT_RE.test(entry.name);
                    return (
                      <div
                        key={entry.path}
                        className="group flex items-center gap-1 rounded-lg hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => (isDir ? setBrowsePath(entry.path) : void openFilePreview(entry.path))}
                          className="flex flex-1 min-w-0 items-center gap-2 px-2 py-1.5 text-left cursor-pointer"
                        >
                          {isDir ? (
                            <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          ) : isImg ? (
                            <FileImage className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          ) : (
                            <FileCode2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          )}
                          <span className="flex-1 truncate text-[12px] text-[var(--text-primary)]">{entry.name}</span>
                          {isDir ? (
                            <ChevronRight className="w-3 h-3 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 shrink-0" />
                          ) : entry.size !== undefined ? (
                            <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
                              {formatBytes(entry.size)}
                            </span>
                          ) : null}
                        </button>
                        {!isDir && (
                          <button
                            type="button"
                            onClick={() => void handleDownloadTarget(entry.path)}
                            disabled={downloadingTarget === entry.path}
                            title={`下载 ${entry.name}`}
                            aria-label={`下载 ${entry.name}`}
                            className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] transition-all cursor-pointer shrink-0"
                          >
                            {downloadingTarget === entry.path ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {/* ======================== TAB 3: 产物 ======================== */}
        {activeTab === 'artifacts' && (
          <>
            {artifacts.length > 0 && (
              <div className="flex items-center gap-1 flex-wrap">
                {(
                  [
                    { id: 'all', label: '全部', count: artifactCounts.all },
                    { id: 'image', label: '图片', count: artifactCounts.image },
                    { id: 'file', label: '文件', count: artifactCounts.file },
                    { id: 'url', label: '链接', count: artifactCounts.url },
                  ] as const
                )
                  .filter((f) => f.id === 'all' || f.count > 0)
                  .map((f) => {
                    const active = artifactFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setArtifactFilter(f.id)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                          active
                            ? 'bg-ink-btn shadow-xs'
                            : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <span>{f.label}</span>
                        <span className={cn('tabular-nums text-[10px]', active ? 'opacity-80' : 'text-[var(--text-muted)]')}>
                          {f.count}
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}

            {filteredArtifacts.length === 0 ? (
              <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-8 text-center space-y-1.5">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">暂无产物</div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  群聊讨论中提及的服务器文件、图片或链接会自动归集在这里，方便一键预览或复制。
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredArtifacts.map((art) => (
                  <div
                    key={art.id}
                    className="group flex items-center gap-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-2 hover:border-[var(--border-strong)] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        art.kind === 'url'
                          ? window.open(art.target, '_blank', 'noopener,noreferrer')
                          : void openFilePreview(art.target)
                      }
                      className="flex flex-1 items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <div className="h-8 w-8 rounded-lg bg-[var(--bg-surface-2)] inline-flex items-center justify-center shrink-0">
                        {art.kind === 'image' ? (
                          <FileImage className="w-4 h-4 text-[var(--accent)]" />
                        ) : art.kind === 'url' ? (
                          <Link2 className="w-4 h-4 text-[var(--accent)]" />
                        ) : (
                          <FileCode2 className="w-4 h-4 text-[var(--text-secondary)]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">{art.label}</span>
                          {art.kind === 'url' && <ExternalLink className="w-3 h-3 text-[var(--text-muted)] shrink-0" />}
                        </div>
                        <div className="truncate text-[10.5px] text-[var(--text-muted)]">{art.sublabel}</div>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {(art.kind !== 'url' || DOWNLOADABLE_URL_EXT_RE.test(art.target)) && (
                        <button
                          type="button"
                          onClick={() => void handleDownloadTarget(art.target, art.kind === 'url')}
                          disabled={downloadingTarget === art.target}
                          title={`下载 ${art.label}`}
                          aria-label={`下载 ${art.label}`}
                          className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                        >
                          {downloadingTarget === art.target ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyText(art.target)}
                        title={art.kind === 'url' ? '复制链接' : '复制路径'}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-all cursor-pointer"
                      >
                        {copiedTarget === art.target ? (
                          <Check className="hb-pop-in w-3.5 h-3.5 text-[var(--ok)]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Hermes 1.0.0 Dynamic Group Members Modal (add/remove mid-conversation without losing history) */}
      <Modal
        open={memberModalOpen}
        onClose={() => setMemberModalOpen(false)}
        title="编辑群聊成员"
        subtitle="Hermes 1.0.0 支持对话中途随时增减智能体，现有讨论记录不会丢失"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setMemberModalOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={savingMembers}
              disabled={draftProfiles.length < 2}
              onClick={() => void handleSaveGroupMembers()}
            >
              保存成员 ({draftProfiles.length})
            </Button>
          </>
        }
      >
        <div className="space-y-2 max-h-[55vh] overflow-y-auto">
          {allProfiles.map((p) => {
            const checked = draftProfiles.includes(p.name);
            return (
              <button
                key={p.name}
                type="button"
                onClick={() =>
                  setDraftProfiles((prev) =>
                    prev.includes(p.name) ? prev.filter((x) => x !== p.name) : [...prev, p.name],
                  )
                }
                className={cn(
                  'w-full flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer',
                  checked
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]',
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <BotAvatar name={p.name} profile={p} size={28} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {getProfileDisplayName(p)}
                    </div>
                    <div className="text-[10.5px] font-mono-code text-[var(--text-muted)] truncate">
                      @{p.name}{p.description ? ` · ${p.description}` : ''}
                    </div>
                  </div>
                </div>
                <span
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-md border shrink-0 transition-colors',
                    checked
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)]',
                  )}
                >
                  {checked && <Check className="w-3.5 h-3.5" />}
                </span>
              </button>
            );
          })}
        </div>
      </Modal>

      {/* File / Image Preview Modal */}
      <Modal
        open={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
        title={previewFile?.path.split('/').pop() || '预览'}
        subtitle={previewFile?.path}
        size="lg"
        footer={
          previewFile && !previewFile.loading ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => handleCopyText(previewFile.path)}>
                <Copy className="w-3.5 h-3.5" /> 复制路径
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={downloadingTarget === previewFile.path}
                onClick={() => void handleDownloadTarget(previewFile.path)}
              >
                <Download className="w-3.5 h-3.5" />
                {previewFile.dataUrl ? '下载图片' : '下载文件'}
              </Button>
            </>
          ) : undefined
        }
      >
        {previewFile?.loading ? (
          <Skeleton className="h-56 w-full" />
        ) : previewFile?.dataUrl ? (
          <img
            src={previewFile.dataUrl}
            alt={previewFile.path}
            className="max-h-[68vh] mx-auto rounded-xl border border-[var(--border-subtle)]"
          />
        ) : previewFile?.isBinary ? (
          <BinaryFilePreviewCard filePath={previewFile.path} />
        ) : (
          <pre className="max-h-[68vh] overflow-auto rounded-xl bg-[var(--code-bg)] p-4 text-xs font-mono-code whitespace-pre-wrap">
            {previewFile?.text ?? ''}
          </pre>
        )}
      </Modal>

      {/* Git Diff Preview Modal */}
      <Modal open={Boolean(diffFile)} onClose={() => setDiffFile(null)} title={diffFile?.file || 'Git Diff'} size="lg">
        <pre className="max-h-[68vh] overflow-auto rounded-xl bg-[var(--code-bg)] p-4 text-xs font-mono-code whitespace-pre-wrap">
          {(diffFile?.diff ?? '').split('\n').map((line, i) => (
            <div
              key={i}
              className={
                line.startsWith('+') && !line.startsWith('+++')
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : line.startsWith('-') && !line.startsWith('---')
                    ? 'text-rose-600 dark:text-rose-400'
                    : ''
              }
            >
              {line}
            </div>
          ))}
        </pre>
      </Modal>
    </aside>
  );
}
