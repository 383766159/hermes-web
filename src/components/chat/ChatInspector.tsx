import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileImage,
  Folder,
  GitBranch,
  Home,
  Inbox as InboxIcon,
  Link2,
  ListTree,
  Loader2,
  Maximize2,
  MessageSquare,
  Pause,
  Pin,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share,
  Sparkles,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { apiGet, apiPost, apiPut, withProfile } from '@/lib/api';
import {
  asList,
  extractMessageImages,
  extractMessageText,
  formatBytes,
  formatCompactNumber,
  formatRelativeTime,
} from '@/lib/format';
import { formatReasoningLabel, normalizeReasoningEffort, saveBotProfileAppearance } from '@/lib/profiles';
import { useGlide } from '@/lib/motion';
import { queryClient } from '@/lib/queryClient';
import { useUiStore, type ChatInspectorTab } from '@/stores/uiStore';
import { useChatStore } from '@/stores/chatStore';
import {
  sessionRecencyMs,
  useInbox,
  useModelInfo,
  useProfileConfig,
  useSessionWorktrees,
} from '@/hooks/useGatewayQueries';
import type { FsEntry, ProfileItem, SessionMessage, SessionSummary } from '@/types/gateway';
import { BotAvatar, type BotAvatarState } from '@/components/ui/BotAvatar';
import { useCacheCountdown, WorktreeBranchesStrip } from '@/components/chat/ContextArcGauge';
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer';
import { Button } from '@/components/ui/Button';
import { BinaryFilePreviewCard } from '@/components/ui/MediaElements';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/EmptyState';
import {
  DOWNLOADABLE_URL_EXT_RE,
  buildFsApiPath,
  downloadDataOrUrl,
  downloadServerFile,
  normalizeLocalPath,
} from '@/lib/media';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

type NormalizedTab = 'overview' | 'workspace' | 'artifacts' | 'preview';

function normalizeInspectorTab(tab: ChatInspectorTab): NormalizedTab {
  if (tab === 'workspace' || tab === 'files' || tab === 'changes') return 'workspace';
  if (tab === 'artifacts') return 'artifacts';
  if (tab === 'preview') return 'preview';
  return 'overview';
}

export interface TurnAnchor {
  domId: string;
  preview: string;
}

interface ExtractedArtifact {
  id: string;
  kind: 'image' | 'file' | 'url';
  target: string;
  label: string;
  sublabel: string;
  previewDataUrl?: string;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

function extractArtifactsFromMessages(messages: SessionMessage[]): ExtractedArtifact[] {
  const seen = new Set<string>();
  const items: ExtractedArtifact[] = [];

  const add = (kind: 'image' | 'file' | 'url', target: string, previewDataUrl?: string) => {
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
    items.push({ id: clean, kind, target: clean, label, sublabel, previewDataUrl });
  };

  let inlineImgIdx = 0;
  for (const m of messages) {
    const imgs = extractMessageImages(m.content);
    for (const url of imgs) {
      inlineImgIdx += 1;
      if (url.startsWith('data:image/')) {
        const key = `inline-img-${inlineImgIdx}-${url.slice(0, 48)}`;
        if (!seen.has(key)) {
          seen.add(key);
          items.push({
            id: key,
            kind: 'image',
            target: url,
            label: `对话图片 #${inlineImgIdx}`,
            sublabel: '内嵌图片附件',
            previewDataUrl: url,
          });
        }
      } else {
        add('image', url, url);
      }
    }

    const txt = extractMessageText(m.content);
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

function formatConversationMarkdown(title: string, botName: string, messages: SessionMessage[]): string {
  const lines: string[] = [`# ${title}`, ''];
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const text = extractMessageText(m.content).trim();
    if (!text) continue;
    const speaker = m.role === 'user' ? '我' : botName;
    lines.push(`**${speaker}：**\n\n${text}`, '', '---', '');
  }
  return lines.join('\n').trim();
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

const EMPTY_SUBAGENTS: Array<{ id: string; name: string; status: string; detail?: string; updatedAt: number }> = [];

export function ChatInspector({
  sessionId,
  session,
  sessions = [],
  profile,
  botDisplayName,
  profileName,
  messages,
  userTurnAnchors = [],
  totalToolCalls = 0,
  contextTokens,
  contextTokensEstimated = false,
  isStreaming = false,
  avatarState = 'idle',
  onResizingChange,
  onSelectSession,
  onNewSession,
  onPin,
  onBranch,
  onDelete,
  onOpenSearch,
  mobileSheet = false,
}: {
  sessionId?: string;
  session?: SessionSummary;
  sessions?: SessionSummary[];
  profile?: ProfileItem;
  botDisplayName: string;
  profileName: string;
  messages: SessionMessage[];
  userTurnAnchors?: TurnAnchor[];
  totalToolCalls?: number;
  contextTokens: number;
  contextTokensEstimated?: boolean;
  isStreaming?: boolean;
  avatarState?: BotAvatarState;
  onResizingChange?: (dragging: boolean) => void;
  onSelectSession?: (id: string) => void;
  onNewSession?: () => void;
  onPin?: () => void;
  onBranch?: () => void;
  onDelete?: () => void;
  onOpenSearch?: () => void;
  mobileSheet?: boolean;
}) {
  const navigate = useNavigate();
  const rawTab = useUiStore((s) => s.rightPanelTab);
  const setTab = useUiStore((s) => s.setRightPanelTab);
  const setOpen = useUiStore((s) => s.setRightPanelOpen);
  const panelWidth = useUiStore((s) => s.rightPanelWidth);
  const setPanelWidth = useUiStore((s) => s.setRightPanelWidth);
  const splitPreview = useUiStore((s) => s.splitPreview);
  const openSplitPreview = useUiStore((s) => s.openSplitPreview);
  const closeSplitPreview = useUiStore((s) => s.closeSplitPreview);
  const setModelPickerOpen = useUiStore((s) => s.setModelPickerOpen);
  const openSettings = useUiStore((s) => s.openSettings);

  const activeTab = normalizeInspectorTab(rawTab);
  const subagents = useChatStore((s) => (sessionId ? s.subagents[sessionId] ?? EMPTY_SUBAGENTS : EMPTY_SUBAGENTS));
  const realtimeUsage = useChatStore((s) => (sessionId ? s.sessionUsage[sessionId] : undefined));

  const { data: modelInfo } = useModelInfo(profileName);
  const { data: profileConfig } = useProfileConfig(profileName);
  const { data: worktrees = [] } = useSessionWorktrees(sessionId, profileName);
  const { data: inboxData } = useInbox(profileName, 10);
  const {
    data: mcpServers = [],
    refetch: refetchMcp,
  } = useQuery({
    queryKey: ['mcp-servers', profileName],
    queryFn: async () => {
      try {
        return asList<any>(await apiGet(withProfile('/api/mcp/servers', profileName)), 'servers', 'items');
      } catch {
        return [] as any[];
      }
    },
    staleTime: 30_000,
  });
  const [mcpExpanded, setMcpExpanded] = useState(false);
  const [busyMcpName, setBusyMcpName] = useState<string | null>(null);
  const [splitHtmlMode, setSplitHtmlMode] = useState<'render' | 'source'>('render');

  const [copiedId, setCopiedId] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [editingBotName, setEditingBotName] = useState(false);
  const [botNameDraft, setBotNameDraft] = useState(botDisplayName);
  const [outlineExpanded, setOutlineExpanded] = useState(false);
  const [outlineQuery, setOutlineQuery] = useState('');
  const [artifactFilter, setArtifactFilter] = useState<'all' | 'image' | 'file' | 'url'>('all');
  const [browsePath, setBrowsePath] = useState('');
  const [fsQuery, setFsQuery] = useState('');
  const [gitOpen, setGitOpen] = useState(true);
  const [busyCronId, setBusyCronId] = useState<string | null>(null);
  const [draggingResize, setDraggingResize] = useState(false);
  const [downloadingTarget, setDownloadingTarget] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<{ path: string; text?: string; dataUrl?: string; isBinary?: boolean; loading?: boolean } | null>(null);
  const [diffFile, setDiffFile] = useState<{ file: string; diff: string } | null>(null);
  const dragStartRef = useRef<{ x: number; w: number } | null>(null);

  useEffect(() => {
    setBotNameDraft(botDisplayName);
    setEditingBotName(false);
  }, [botDisplayName, profileName]);

  useEffect(() => {
    setBrowsePath('');
    setFsQuery('');
    setOutlineQuery('');
    setOutlineExpanded(false);
  }, [sessionId, profileName]);

  // Smooth left-edge drag-to-resize (persisted to uiStore.rightPanelWidth)
  useEffect(() => {
    onResizingChange?.(draggingResize);
    if (!draggingResize) return undefined;
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const next = start.w + (start.x - e.clientX);
      setPanelWidth(next);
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

  // Scheduled jobs for this Bot (auto-invalidated by WS `cron.changed` via prefix `['cron-jobs']`)
  const {
    data: cronJobs = [],
    isLoading: cronLoading,
    refetch: refetchCron,
  } = useQuery({
    queryKey: ['cron-jobs', profileName],
    queryFn: async () => {
      try {
        const res = await apiGet<unknown>(withProfile('/api/cron/jobs', profileName));
        return asList<any>(res, 'jobs', 'items');
      } catch {
        return [] as any[];
      }
    },
    staleTime: 30_000,
    enabled: activeTab === 'overview',
  });

  // Memory provider summary for this Bot (matching DS-Bot's right-drawer memory row)
  const { data: memData } = useQuery({
    queryKey: ['memory', profileName],
    queryFn: async () => {
      try {
        return await apiGet<any>(withProfile('/api/memory', profileName));
      } catch {
        return null;
      }
    },
    staleTime: 60_000,
    enabled: activeTab === 'overview',
  });

  const { data: cwdData } = useQuery({
    queryKey: ['fs-default-cwd'],
    queryFn: () => apiGet<{ cwd: string }>('/api/fs/default-cwd'),
    staleTime: 120_000,
    enabled: activeTab === 'workspace',
  });

  const effectivePath = browsePath || session?.cwd || cwdData?.cwd || '/home/ubuntu';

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

  const artifacts = useMemo(() => extractArtifactsFromMessages(messages), [messages]);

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

  // Context usage meter (single-window occupancy) + Cumulative billing tokens + Cache hit ratio
  const contextLimit =
    (realtimeUsage?.contextLimit && realtimeUsage.contextLimit > 0 ? realtimeUsage.contextLimit : 0) ||
    modelInfo?.effective_context_length ||
    modelInfo?.auto_context_length ||
    128_000;
  const clampedContextTokens = Math.min(contextTokens, contextLimit);
  const ctxPct = Math.min(100, contextLimit > 0 ? Math.round((clampedContextTokens / contextLimit) * 100) : 0);
  const ctxBarColor =
    ctxPct >= 85 ? 'bg-rose-500' : ctxPct >= 65 ? 'bg-amber-500' : 'bg-[var(--accent)]';
  const cacheCountdown = useCacheCountdown(realtimeUsage?.cacheWarmUntil);

  const cumulativeTokens = useMemo(() => {
    const rtIn = realtimeUsage?.inputTokens ?? 0;
    const rtOut = realtimeUsage?.outputTokens ?? 0;
    const rtCache = realtimeUsage?.cacheReadTokens ?? 0;
    const sIn = session?.input_tokens ?? 0;
    const sOut = session?.output_tokens ?? 0;
    const sCache = session?.cache_read_tokens ?? 0;
    return Math.max(rtIn + rtOut + rtCache, sIn + sOut + sCache);
  }, [realtimeUsage, session]);

  const cacheHitPct = useMemo(() => {
    if (typeof realtimeUsage?.cacheHitPct === 'number') return realtimeUsage.cacheHitPct;
    const cacheRead = Math.max(realtimeUsage?.cacheReadTokens ?? 0, session?.cache_read_tokens ?? 0);
    const input = Math.max(realtimeUsage?.inputTokens ?? 0, session?.input_tokens ?? 0);
    if (cacheRead <= 0) return null;
    const denom = cacheRead + input;
    if (denom <= 0) return null;
    return Math.min(99, Math.round((cacheRead / denom) * 100));
  }, [realtimeUsage?.cacheHitPct, realtimeUsage?.cacheReadTokens, realtimeUsage?.inputTokens, session?.cache_read_tokens, session?.input_tokens]);

  const activeModel = modelInfo?.model || session?.model || '未选择模型';
  const activeProvider = modelInfo?.provider || session?.provider || '';
  const currentReasoning = normalizeReasoningEffort(
    (profileConfig?.agent as Record<string, unknown> | undefined)?.reasoning_effort ?? modelInfo?.reasoning_effort,
  );
  const reasoningLabel =
    currentReasoning && currentReasoning !== 'auto' ? formatReasoningLabel(currentReasoning, false) : '';

  const memorySummary = useMemo(() => {
    const enabled = (profileConfig?.memory as Record<string, unknown> | undefined)?.memory_enabled;
    if (enabled === false) return '记忆已关闭';
    const provider = memData?.active || memData?.active_provider;
    if (typeof provider === 'string' && provider.trim()) return provider.trim();
    return '内置持久记忆';
  }, [profileConfig?.memory, memData]);

  // Turn outline filtering & windowing
  const indexedAnchors = useMemo(
    () => userTurnAnchors.map((a, i) => ({ ...a, num: i + 1 })),
    [userTurnAnchors],
  );
  const filteredAnchors = useMemo(() => {
    const q = outlineQuery.trim().toLowerCase();
    if (!q) return indexedAnchors;
    return indexedAnchors.filter((a) => a.preview.toLowerCase().includes(q));
  }, [indexedAnchors, outlineQuery]);

  const visibleAnchors = useMemo(() => {
    if (outlineExpanded || outlineQuery.trim() || filteredAnchors.length <= 6) {
      return filteredAnchors;
    }
    return filteredAnchors.slice(-6);
  }, [filteredAnchors, outlineExpanded, outlineQuery]);

  // Recent non-archived sessions for this Bot
  const recentBotSessions = useMemo(() => {
    return [...sessions]
      .filter((s) => !s.archived && !s.hidden)
      .sort((a, b) => {
        if (a.id === sessionId) return -1;
        if (b.id === sessionId) return 1;
        return sessionRecencyMs(b) - sessionRecencyMs(a);
      })
      .slice(0, 5);
  }, [sessions, sessionId]);

  const enabledCronCount = useMemo(
    () => cronJobs.filter((j: any) => j.enabled !== false).length,
    [cronJobs],
  );

  // Dual-spring elastic tab glide (DS-Bot SPRING_LEAD / SPRING_TRAIL)
  const glide = useGlide(`${activeTab}:${gitFiles.length}:${artifacts.length}:${splitPreview ? 1 : 0}`);

  const handleSaveBotName = async () => {
    setEditingBotName(false);
    const trimmed = botNameDraft.trim();
    if (!trimmed || trimmed === botDisplayName) {
      setBotNameDraft(botDisplayName);
      return;
    }
    try {
      await saveBotProfileAppearance(profileName, { title: trimmed });
      await queryClient.invalidateQueries({ queryKey: ['profiles'] });
      toast.success(`已将智能体名称更新为「${trimmed}」`);
    } catch (err) {
      setBotNameDraft(botDisplayName);
      toast.error(`修改名称失败：${(err as Error).message}`);
    }
  };

  const handleCopyMarkdown = () => {
    const title = session?.title || session?.preview || botDisplayName;
    const md = formatConversationMarkdown(title, botDisplayName, messages);
    if (!md) {
      toast.info('当前暂无可复制的对话内容');
      return;
    }
    void navigator.clipboard.writeText(md).then(() => {
      setCopiedMarkdown(true);
      toast.success('已复制完整对话为 Markdown');
      setTimeout(() => setCopiedMarkdown(false), 1600);
    });
  };

  const handleDownloadMarkdown = () => {
    const title = session?.title || session?.preview || botDisplayName;
    const md = formatConversationMarkdown(title, botDisplayName, messages);
    if (!md) {
      toast.info('当前暂无可导出的对话内容');
      return;
    }
    const safeBot = botDisplayName.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 24) || 'hermes';
    const safeTitle = title.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 36) || 'chat';
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `${safeBot}-${safeTitle}-${stamp}.md`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`已导出 ${filename}`);
  };

  const handleDownloadTarget = async (target: string, isUrl = false) => {
    if (downloadingTarget) return;
    setDownloadingTarget(target);
    try {
      if (isUrl || target.startsWith('data:') || target.startsWith('blob:')) {
        await downloadDataOrUrl(target, { profile: profileName, sessionId });
      } else {
        await downloadServerFile(target, { profile: profileName, sessionId });
      }
    } catch {
      // toast handled in helper
    } finally {
      setDownloadingTarget(null);
    }
  };

  const openFilePreview = async (filePath: string) => {
    const fileName = filePath.split('/').pop() || '预览';
    if (filePath.startsWith('data:image/')) {
      if (!mobileSheet) {
        openSplitPreview({ kind: 'image', title: '对话图片', content: filePath });
      } else {
        setPreviewFile({ path: '对话图片', dataUrl: filePath });
      }
      return;
    }
    if (!mobileSheet) {
      openSplitPreview({ kind: 'file', title: fileName, subtitle: filePath, path: filePath, content: '正在加载…' });
    } else {
      setPreviewFile({ path: filePath, loading: true });
    }
    try {
      if (IMAGE_EXT_RE.test(filePath)) {
        const res = await apiGet<{ dataUrl?: string }>(
          buildFsApiPath('/api/fs/read-data-url', filePath, { profile: profileName, sessionId }),
        );
        if (!mobileSheet && res?.dataUrl) {
          openSplitPreview({ kind: 'image', title: fileName, subtitle: filePath, path: filePath, content: res.dataUrl });
        } else {
          setPreviewFile({ path: filePath, dataUrl: res?.dataUrl });
        }
      } else {
        const res = await apiGet<{ text?: string; binary?: boolean }>(
          withProfile(`/api/fs/read-text?path=${encodeURIComponent(filePath)}`, profileName),
        );
        if (res?.binary) {
          setPreviewFile({ path: filePath, isBinary: true });
        } else {
          const text = res?.text ?? '';
          if (!mobileSheet) {
            const lower = filePath.toLowerCase();
            const kind = lower.endsWith('.html') || lower.endsWith('.htm')
              ? 'html'
              : lower.endsWith('.md') || lower.endsWith('.markdown')
                ? 'markdown'
                : 'file';
            openSplitPreview({ kind, title: fileName, subtitle: filePath, path: filePath, content: text });
          } else {
            setPreviewFile({ path: filePath, text });
          }
        }
      }
    } catch (err) {
      const msg = `读取失败：${(err as Error).message}`;
      if (!mobileSheet) {
        openSplitPreview({ kind: 'file', title: fileName, subtitle: filePath, path: filePath, content: msg });
      } else {
        setPreviewFile({ path: filePath, text: msg });
      }
    }
  };

  const openGitDiff = async (file: string) => {
    try {
      const res = await apiGet<{ diff?: string; patch?: string }>(
        `/api/git/file-diff?path=${encodeURIComponent(effectivePath)}&file=${encodeURIComponent(file)}`,
      );
      const diffText = res?.diff || res?.patch || '（无差异）';
      if (!mobileSheet) {
        openSplitPreview({ kind: 'diff', title: file.split('/').pop() || file, subtitle: file, path: file, content: diffText });
      } else {
        setDiffFile({ file, diff: diffText });
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleToggleMcpServer = async (srv: any) => {
    const nextEnabled = srv.enabled === false;
    setBusyMcpName(srv.name);
    try {
      await apiPut(withProfile(`/api/mcp/servers/${encodeURIComponent(srv.name)}/enabled`, profileName), {
        enabled: nextEnabled,
      });
      await refetchMcp();
      toast.success(`${srv.name} 已${nextEnabled ? '启用' : '停用'}`);
    } catch (err) {
      toast.error(`切换失败：${(err as Error).message}`);
    } finally {
      setBusyMcpName(null);
    }
  };

  const goParentDir = () => {
    const clean = effectivePath.replace(/\/+$/, '');
    const idx = clean.lastIndexOf('/');
    if (idx > 0) setBrowsePath(clean.slice(0, idx));
    else if (idx === 0) setBrowsePath('/');
  };

  const handleCopyId = () => {
    if (!sessionId) return;
    void navigator.clipboard.writeText(sessionId).then(() => {
      setCopiedId(true);
      toast.success('已复制会话 ID');
      setTimeout(() => setCopiedId(false), 1500);
    });
  };

  const handleCopyText = (val: string) => {
    void navigator.clipboard.writeText(val).then(() => {
      setCopiedTarget(val);
      toast.success('已复制');
      setTimeout(() => setCopiedTarget(null), 1400);
    });
  };

  const handleJumpToTurn = (domId: string) => {
    const el = document.getElementById(domId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleToggleCron = async (job: any) => {
    setBusyCronId(job.id);
    try {
      const action = job.enabled ? 'pause' : 'resume';
      await apiPost(withProfile(`/api/cron/jobs/${encodeURIComponent(job.id)}/${action}`, profileName));
      await refetchCron();
      toast.success(job.enabled ? '已暂停定时任务' : '已恢复定时任务');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusyCronId(null);
    }
  };

  const handleTriggerCron = async (job: any) => {
    setBusyCronId(job.id);
    try {
      await apiPost(withProfile(`/api/cron/jobs/${encodeURIComponent(job.id)}/trigger`, profileName));
      toast.success(`已触发「${job.name || job.id}」`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusyCronId(null);
    }
  };

  const TABS: Array<{ id: NormalizedTab; label: string; count?: number; tone?: 'warn' | 'neutral' }> = [
    { id: 'overview', label: '总览' },
    { id: 'workspace', label: '工作区', count: gitFiles.length > 0 ? gitFiles.length : undefined, tone: 'warn' },
    { id: 'artifacts', label: '产物', count: artifacts.length > 0 ? artifacts.length : undefined, tone: 'neutral' },
    ...(!mobileSheet && (splitPreview || activeTab === 'preview')
      ? [{ id: 'preview' as const, label: '预览', tone: 'neutral' as const }]
      : []),
  ];

  const botSubtitle = profile?.description?.trim() || (profileName === 'default' ? '默认智能体' : `@${profileName}`);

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

      {/* Top Row: Compact Inline Identity (when off Overview) + Tactile Round Action Buttons */}
      <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-1 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {activeTab !== 'overview' ? (
            <button
              type="button"
              onClick={() => setTab('overview')}
              title="回到总览"
              className="flex items-center gap-2 min-w-0 rounded-full py-0.5 pr-2 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <motion.div
                layoutId="inspector-hero-avatar"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="shrink-0"
              >
                <BotAvatar name={profileName} profile={profile} size={24} state={avatarState} live />
              </motion.div>
              <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                {botDisplayName}
              </span>
            </button>
          ) : isStreaming ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ok-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ok)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)] animate-pulse" />
              运行中
            </span>
          ) : (
            <span className="text-[11px] font-medium text-[var(--text-muted)] pl-0.5">智能体工作台</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              title="在当前对话中搜索 (⌘F)"
              aria-label="在当前对话中搜索"
              className="hb-round-btn cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => openSettings('model-main')}
            title="智能体设置"
            aria-label="智能体设置"
            className="hb-round-btn cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCopyMarkdown}
            title="复制整段对话为 Markdown"
            aria-label="复制整段对话为 Markdown"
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
            onClick={handleDownloadMarkdown}
            title="下载整段对话为 .md 文件"
            aria-label="下载整段对话为 Markdown 文件"
            className="hb-round-btn cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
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

      {/* Centered Living Hero Identity (DS-Bot details-drawer.js style, shown on Overview) */}
      {activeTab === 'overview' && (
        <div className="flex flex-col items-center px-4 pt-2 pb-3 text-center shrink-0">
          <motion.div
            layoutId="inspector-hero-avatar"
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="mb-2.5"
            title="点我戳一戳"
          >
            <BotAvatar
              name={profileName}
              profile={profile}
              size={60}
              state={avatarState}
              live
              gaze
              pokeable
              pettable
            />
          </motion.div>

          {editingBotName ? (
            <input
              value={botNameDraft}
              onChange={(e) => setBotNameDraft(e.target.value)}
              onBlur={() => void handleSaveBotName()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveBotName();
                if (e.key === 'Escape') {
                  setBotNameDraft(botDisplayName);
                  setEditingBotName(false);
                }
              }}
              autoFocus
              aria-label="修改智能体名称"
              className="h-7 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-center text-[15px] font-semibold text-[var(--text-primary)] focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setBotNameDraft(botDisplayName);
                setEditingBotName(true);
              }}
              title="点击原地重命名智能体"
              className="max-w-full truncate rounded-lg px-2 py-0.5 text-[16px] font-semibold tracking-tight text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-text"
            >
              {botDisplayName}
            </button>
          )}
          <p className="mt-0.5 max-w-[230px] truncate text-[11.5px] text-[var(--text-muted)]" title={botSubtitle}>
            {botSubtitle}
          </p>
        </div>
      )}

      {/* Dual-Spring Elastic Segmented Tabs (SPRING_LEAD / SPRING_TRAIL) */}
      <div className="px-3 pb-2.5 shrink-0">
        <div
          ref={glide.box}
          role="tablist"
          aria-label="工作台视图"
          className={cn(
            'hb-glide-box grid rounded-xl bg-[var(--bg-surface-2)] p-0.5',
            TABS.length === 4 ? 'grid-cols-4' : 'grid-cols-3',
          )}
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
                onClick={() => setTab(t.id)}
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
            {/* Card 1: Session Runtime + Context Meter + Cache Hit + Compact Action Strip */}
            <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2.5">
              {/* Clickable Model Pill + Reasoning Badge */}
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => setModelPickerOpen(true)}
                  title={`切换模型${activeProvider ? ` · 服务商：${activeProvider}` : ''}`}
                  className="group flex items-center gap-1.5 min-w-0 rounded-lg px-1.5 py-1 -ml-1.5 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {activeModel}
                  </span>
                  {activeProvider && (
                    <span className="hidden sm:inline rounded bg-[var(--bg-surface-2)] px-1.5 py-0.2 text-[10px] text-[var(--text-muted)] shrink-0">
                      {activeProvider}
                    </span>
                  )}
                </button>
                {reasoningLabel && (
                  <span className="rounded-md bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] shrink-0">
                    {reasoningLabel}
                  </span>
                )}
              </div>

              {/* Context Window Progress Bar + Cumulative Spend + Cache Hit & Live Countdown + Worktrees */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className="text-[var(--text-muted)] shrink-0"
                    title={
                      contextTokensEstimated
                        ? '历史冷会话根据当前可见消息估算的单轮窗口占用，发起新一轮对话后将更新为上游精确值'
                        : '当前单轮对话占用的模型上下文窗口大小'
                    }
                  >
                    {contextTokensEstimated ? '上下文窗口 (估算)' : '上下文窗口'}
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)] font-medium truncate">
                    {clampedContextTokens > 0
                      ? `${contextTokensEstimated ? '~' : ''}${formatCompactNumber(clampedContextTokens)} / ${formatCompactNumber(contextLimit)} · ${ctxPct}%`
                      : `0 / ${formatCompactNumber(contextLimit)}`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                  <div
                    className={cn('h-full rounded-full transition-all duration-300', ctxBarColor)}
                    style={{ width: `${Math.max(clampedContextTokens > 0 ? 2 : 0, ctxPct)}%` }}
                  />
                </div>
                {(cumulativeTokens > 0 || cacheHitPct !== null || cacheCountdown) && (
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)] tabular-nums">
                    <span>
                      {cumulativeTokens > 0 ? `会话累计 ${formatCompactNumber(cumulativeTokens)}` : '提示词缓存'}
                    </span>
                    {(cacheHitPct !== null || cacheCountdown) && (
                      <span
                        className="font-medium text-[var(--ok)] truncate"
                        title={cacheCountdown ? `Prompt Cache 保活窗口剩余 ${cacheCountdown.label}` : undefined}
                      >
                        {cacheHitPct !== null && cacheCountdown
                          ? `缓存命中 ${cacheHitPct}% · ${cacheCountdown.label}`
                          : cacheCountdown
                            ? `缓存保活 ${cacheCountdown.label}`
                            : `缓存命中 ${cacheHitPct}%`}
                      </span>
                    )}
                  </div>
                )}
                <WorktreeBranchesStrip worktrees={worktrees} />
              </div>

              {/* Compact Footer: Live Metrics + Sleek Icon Action Toolbar */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums min-w-0">
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="w-3 h-3" />
                    {userTurnAnchors.length > 0 ? `${userTurnAnchors.length} 轮` : `${messages.length} 条`}
                  </span>
                  {totalToolCalls > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Wrench className="w-3 h-3" />
                      {totalToolCalls} 次
                    </span>
                  )}
                </div>

                {sessionId ? (
                  <div className="flex items-center gap-0.5 shrink-0">
                    {onPin && (
                      <button
                        type="button"
                        onClick={onPin}
                        title={session?.pinned ? '取消置顶' : '置顶会话'}
                        className={cn(
                          'h-7 w-7 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer',
                          session?.pinned
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onBranch && (
                      <button
                        type="button"
                        onClick={onBranch}
                        title="从此处创建分支"
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyId}
                      title={`复制会话 ID (${sessionId.slice(0, 14)}…)`}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      {copiedId ? (
                        <Check className="hb-pop-in w-3.5 h-3.5 text-[var(--ok)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {onDelete && (
                      <button
                        type="button"
                        onClick={onDelete}
                        title="删除会话"
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--err-soft)] hover:text-[var(--err)] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">新会话就绪</span>
                )}
              </div>
            </section>

            {/* Card 2 (Conditional): Live Subagents when active */}
            {subagents.length > 0 && (
              <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">子智能体运行态</span>
                  <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums">{subagents.length}</span>
                </div>
                <div className="space-y-1.5">
                  {subagents.slice(-5).map((sub) => {
                    const running = sub.status === 'running' || sub.status === 'started';
                    return (
                      <div
                        key={sub.id}
                        className="flex items-start gap-2 rounded-lg bg-[var(--bg-panel)] px-2.5 py-2 border border-[var(--border-subtle)]"
                      >
                        {running ? (
                          <Loader2 className="w-3.5 h-3.5 mt-0.5 text-[var(--accent)] animate-spin shrink-0" />
                        ) : (
                          <Check className="w-3.5 h-3.5 mt-0.5 text-[var(--ok)] shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">{sub.name}</div>
                          {sub.detail && (
                            <div className="text-[10.5px] text-[var(--text-muted)] line-clamp-2 mt-0.5">{sub.detail}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Card 3: Conversation Outline (Turn-by-Turn Quick Jump) */}
            {userTurnAnchors.length > 0 && (
              <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <ListTree className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">对话目录</span>
                    <span className="rounded-full bg-[var(--bg-surface-2)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                      {userTurnAnchors.length}
                    </span>
                  </div>
                  {userTurnAnchors.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setOutlineExpanded((v) => !v)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      {outlineExpanded ? '收起' : `全部 ${userTurnAnchors.length}`}
                    </button>
                  )}
                </div>

                {userTurnAnchors.length > 8 && outlineExpanded && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-[var(--text-muted)]" />
                    <input
                      value={outlineQuery}
                      onChange={(e) => setOutlineQuery(e.target.value)}
                      placeholder="筛选提问…"
                      className="h-7 w-full rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] pl-7 pr-2 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>
                )}

                <div className="space-y-0.5 max-h-52 overflow-y-auto -mx-1 px-1">
                  {visibleAnchors.length === 0 ? (
                    <div className="py-3 text-center text-[11px] text-[var(--text-muted)]">无匹配提问</div>
                  ) : (
                    visibleAnchors.map((anchor) => (
                      <button
                        key={anchor.domId}
                        type="button"
                        onClick={() => handleJumpToTurn(anchor.domId)}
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
                    ))
                  )}
                </div>
              </section>
            )}

            {/* Card 4: Memory Quick Entry (DS-Bot style compact row) */}
            <button
              type="button"
              onClick={() => openSettings('memory')}
              className="group w-full flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] px-3 py-2.5 text-left hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Brain className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold text-[var(--text-primary)]">持久记忆</div>
                  <div className="truncate text-[10.5px] text-[var(--text-muted)]">{memorySummary}</div>
                </div>
              </div>
              <span className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0">
                管理
                <ChevronRight className="w-3 h-3" />
              </span>
            </button>

            {/* Card 5: Scheduled Cron Jobs for this Bot */}
            <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">定时任务</span>
                  {cronJobs.length > 0 && (
                    <span className="rounded-full bg-[var(--bg-surface-2)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                      {enabledCronCount}/{cronJobs.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/tools/cron')}
                  className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  管理
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>

              {cronLoading ? (
                <Skeleton className="h-12 w-full rounded-lg" />
              ) : cronJobs.length === 0 ? (
                <div className="flex items-center justify-between rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-2">
                  <span className="text-[11.5px] text-[var(--text-muted)]">暂无定时任务</span>
                  <button
                    type="button"
                    onClick={() => navigate('/tools/cron')}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    去配置
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {cronJobs.slice(0, 5).map((job: any) => {
                    const isBusy = busyCronId === job.id;
                    const enabled = job.enabled !== false;
                    const sched = job.schedule_display || job.schedule?.expr || '';
                    return (
                      <div
                        key={job.id}
                        title={job.prompt || job.name || job.id}
                        className="group rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-2 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={cn(
                                'h-1.5 w-1.5 rounded-full shrink-0',
                                enabled ? 'bg-[var(--ok)]' : 'bg-[var(--text-muted)] opacity-50',
                              )}
                            />
                            <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                              {job.name || job.id}
                            </span>
                          </div>
                          <div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleCron(job)}
                              title={enabled ? '暂停任务' : '恢复任务'}
                              className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                            >
                              {enabled ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTriggerCron(job)}
                              title="立即触发运行"
                              className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] disabled:opacity-40 cursor-pointer"
                            >
                              <Zap className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)]">
                          <span className="truncate">{sched || '已排程'}</span>
                          {job.next_run_at && (
                            <span className="shrink-0 tabular-nums">下次 {formatRelativeTime(job.next_run_at)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {cronJobs.length > 5 && (
                    <button
                      type="button"
                      onClick={() => navigate('/tools/cron')}
                      className="w-full py-1 text-center text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      查看全部 {cronJobs.length} 个任务 →
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Card 5b: Routines Inbox Quick Summary (Hermes 1.0.0) */}
            <button
              type="button"
              onClick={() => navigate('/inbox')}
              className="group w-full flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] px-3 py-2.5 text-left hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <InboxIcon className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">定时收件箱</span>
                    {(inboxData?.unread_count ?? 0) > 0 && (
                      <span className="rounded-full bg-[var(--ok-soft)] px-1.5 py-[0.5px] text-[9.5px] font-semibold text-[var(--ok)] tabular-nums">
                        {inboxData?.unread_count} 未读
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[10.5px] text-[var(--text-muted)]">
                    {inboxData?.items?.[0]
                      ? `${inboxData.items[0].job_name || '例行任务'} · ${inboxData.items[0].preview || '点击查看'}`
                      : '暂无定时投递结果'}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0" />
            </button>

            {/* Card 5c: Quick MCP Services Status & Live Toggle (Hermes 1.0.0) */}
            <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => (mcpServers.length > 0 ? setMcpExpanded((v) => !v) : openSettings('mcp'))}
                  className="flex flex-1 items-center gap-2 min-w-0 text-left cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold text-[var(--text-primary)]">MCP 服务</div>
                    <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                      {mcpServers.length > 0
                        ? `已启用 ${mcpServers.filter((s: any) => s.enabled !== false).length} / ${mcpServers.length} 个服务`
                        : '暂未配置 MCP 服务'}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openSettings('mcp')}
                    className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    管理
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {mcpExpanded && mcpServers.length > 0 && (
                <div className="border-t border-[var(--border-subtle)] px-2.5 py-2 space-y-1">
                  {mcpServers.slice(0, 6).map((srv: any) => {
                    const enabled = srv.enabled !== false;
                    const busy = busyMcpName === srv.name;
                    return (
                      <div
                        key={srv.name}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">{srv.name}</div>
                          {srv.source === 'plugin' && (
                            <div className="text-[9.5px] text-[var(--text-muted)]">插件内置 · {srv.plugin}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleMcpServer(srv)}
                          aria-label={`切换 ${srv.name}`}
                          className={cn(
                            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50',
                            enabled ? 'bg-[var(--ok)]' : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]',
                          )}
                        >
                          <span
                            className={cn(
                              'inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform',
                              enabled ? 'translate-x-[18px]' : 'translate-x-[3px]',
                            )}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Card 6: Recent Sessions of this Bot (Quick Thread Switcher) */}
            {recentBotSessions.length > 0 && onSelectSession && (
              <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)] truncate">
                    最近会话
                  </span>
                  {onNewSession && (
                    <button
                      type="button"
                      onClick={onNewSession}
                      className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      新建
                    </button>
                  )}
                </div>

                <div className="space-y-0.5 -mx-1 px-1">
                  {recentBotSessions.map((s) => {
                    const isCurrent = s.id === sessionId;
                    const title = s.title || s.preview || s.id;
                    const ts = sessionRecencyMs(s);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          if (!isCurrent) onSelectSession(s.id);
                        }}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer',
                          isCurrent
                            ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isCurrent ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] shrink-0" />
                          ) : s.pinned ? (
                            <Pin className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                          ) : null}
                          <span className={cn('truncate text-[12px]', isCurrent && 'font-medium')}>
                            {title}
                          </span>
                        </div>
                        <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
                          {ts > 0 ? formatRelativeTime(ts) : ''}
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
            {/* Compact Directory Breadcrumb Bar */}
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
              <span
                title={effectivePath}
                className="flex-1 truncate font-mono-code text-[11px] text-[var(--text-secondary)] px-1"
              >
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

            {/* Git Changes Section */}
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
                    <ChevronDown
                      className={cn(
                        'w-3.5 h-3.5 text-[var(--text-muted)] transition-transform',
                        !gitOpen && '-rotate-90',
                      )}
                    />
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
                        title={`查看 ${f.path} 差异`}
                        className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <span className="truncate font-mono-code text-[11px] text-[var(--text-primary)]">
                          {f.path}
                        </span>
                        <span
                          className={cn(
                            'rounded px-1.5 py-[1px] text-[10px] font-semibold shrink-0',
                            badge.cls,
                          )}
                        >
                          {badge.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Directory File Explorer Card */}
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
                  <Skeleton className="h-7 w-3/4 rounded-lg" />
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
                          <span className="flex-1 truncate text-[12px] text-[var(--text-primary)]">
                            {entry.name}
                          </span>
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
                  对话中提及的服务器文件、图片或链接会自动归集在这里，方便一键预览或复制。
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
                      {art.previewDataUrl ? (
                        <img
                          src={art.previewDataUrl}
                          alt={art.label}
                          className="h-8 w-8 rounded-lg object-cover border border-[var(--border-subtle)] shrink-0"
                        />
                      ) : (
                        <div className="h-8 w-8 rounded-lg bg-[var(--bg-surface-2)] inline-flex items-center justify-center shrink-0">
                          {art.kind === 'image' ? (
                            <FileImage className="w-4 h-4 text-[var(--accent)]" />
                          ) : art.kind === 'url' ? (
                            <Link2 className="w-4 h-4 text-[var(--accent)]" />
                          ) : (
                            <FileCode2 className="w-4 h-4 text-[var(--text-secondary)]" />
                          )}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                            {art.label}
                          </span>
                          {art.kind === 'url' && (
                            <ExternalLink className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                          )}
                        </div>
                        <div className="truncate text-[10.5px] text-[var(--text-muted)]">
                          {art.sublabel}
                        </div>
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
                      {!art.target.startsWith('data:image/') && (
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
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ======================== TAB 4: 分屏预览 (Hermes 1.0.0 Split Pane) ======================== */}
        {activeTab === 'preview' && (
          <div className="flex h-full min-h-[340px] flex-col space-y-2.5">
            {!splitPreview ? (
              <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-10 text-center space-y-2">
                <Columns2 className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
                <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">分屏预览就绪</div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  在「工作区」点击任意代码文件或 Git 变更，或在「产物」点击 HTML / Markdown / 图片，即可在对话右侧实时分屏对照查看。
                </p>
                <div className="pt-1 flex items-center justify-center gap-2">
                  <Button variant="secondary" size="xs" onClick={() => setTab('workspace')}>
                    浏览工作区
                  </Button>
                  <Button variant="secondary" size="xs" onClick={() => setTab('artifacts')}>
                    查看产物
                  </Button>
                </div>
              </div>
            ) : (
              <section className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)]">
                {/* Split Header */}
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 shrink-0">
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                      {splitPreview.title}
                    </div>
                    {splitPreview.subtitle && (
                      <div className="truncate font-mono-code text-[10px] text-[var(--text-muted)]">
                        {splitPreview.subtitle}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {splitPreview.kind === 'html' && (
                      <div className="inline-flex rounded-lg bg-[var(--bg-surface-2)] p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setSplitHtmlMode('render')}
                          className={cn(
                            'rounded-md px-2 py-0.5 font-medium cursor-pointer',
                            splitHtmlMode === 'render'
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                              : 'text-[var(--text-muted)]',
                          )}
                        >
                          渲染
                        </button>
                        <button
                          type="button"
                          onClick={() => setSplitHtmlMode('source')}
                          className={cn(
                            'rounded-md px-2 py-0.5 font-medium cursor-pointer',
                            splitHtmlMode === 'source'
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                              : 'text-[var(--text-muted)]',
                          )}
                        >
                          源码
                        </button>
                      </div>
                    )}
                    {splitPreview.path && (
                      <button
                        type="button"
                        onClick={() =>
                          splitPreview.kind === 'diff'
                            ? setDiffFile({ file: splitPreview.path || splitPreview.title, diff: splitPreview.content })
                            : setPreviewFile(
                                splitPreview.kind === 'image'
                                  ? { path: splitPreview.path || splitPreview.title, dataUrl: splitPreview.content }
                                  : { path: splitPreview.path || splitPreview.title, text: splitPreview.content },
                              )
                        }
                        title="放大至全屏弹窗"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={closeSplitPreview}
                      title="关闭当前预览"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Split Body */}
                <div className="flex-1 min-h-0 overflow-auto p-3">
                  {splitPreview.kind === 'image' ? (
                    <img
                      src={splitPreview.content}
                      alt={splitPreview.title}
                      className="mx-auto max-h-[65vh] rounded-lg border border-[var(--border-subtle)] object-contain"
                    />
                  ) : splitPreview.kind === 'html' && splitHtmlMode === 'render' ? (
                    <iframe
                      title={splitPreview.title}
                      sandbox="allow-scripts"
                      srcDoc={splitPreview.content}
                      className="h-[64vh] w-full rounded-lg border border-[var(--border-subtle)] bg-white"
                    />
                  ) : splitPreview.kind === 'markdown' ? (
                    <div className="text-[12.5px] leading-relaxed select-text">
                      <MarkdownRenderer content={splitPreview.content} profile={profileName} sessionId={sessionId} />
                    </div>
                  ) : splitPreview.kind === 'diff' ? (
                    <pre className="rounded-lg bg-[var(--code-bg)] p-3 text-[11px] font-mono-code whitespace-pre-wrap select-text leading-relaxed">
                      {splitPreview.content.split('\n').map((line, i) => (
                        <div
                          key={i}
                          className={
                            line.startsWith('+') && !line.startsWith('+++')
                              ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/8 -mx-3 px-3'
                              : line.startsWith('-') && !line.startsWith('---')
                                ? 'text-rose-600 dark:text-rose-400 bg-rose-500/8 -mx-3 px-3'
                                : line.startsWith('@@')
                                  ? 'text-[var(--accent)] opacity-85'
                                  : ''
                          }
                        >
                          {line}
                        </div>
                      ))}
                    </pre>
                  ) : (
                    <pre className="rounded-lg bg-[var(--code-bg)] p-3 text-[11px] font-mono-code whitespace-pre-wrap select-text leading-relaxed">
                      {splitPreview.content}
                    </pre>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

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
              {!previewFile.dataUrl?.startsWith('data:image/') && (
                <Button variant="ghost" size="sm" onClick={() => handleCopyText(previewFile.path)}>
                  <Copy className="w-3.5 h-3.5" /> 复制路径
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                loading={downloadingTarget === (previewFile.dataUrl || previewFile.path)}
                onClick={() =>
                  void handleDownloadTarget(
                    previewFile.path === '对话图片' && previewFile.dataUrl ? previewFile.dataUrl : previewFile.path,
                    previewFile.path === '对话图片',
                  )
                }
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
          <BinaryFilePreviewCard filePath={previewFile.path} profile={profileName} sessionId={sessionId} />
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
