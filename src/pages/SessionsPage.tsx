import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Archive,
  Download,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useSessions } from '@/hooks/useGatewayQueries';
import { useUiStore } from '@/stores/uiStore';
import { apiDel, apiGet, withProfile } from '@/lib/api';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { formatCompactNumber, formatRelativeTime, getInitials } from '@/lib/format';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import type { SessionSummary } from '@/types/gateway';
import { toast } from 'sonner';

export function SessionsPage() {
  const navigate = useNavigate();
  const activeProfile = useUiStore((s) => s.activeProfile);
  const openSessionTab = useUiStore((s) => s.openSessionTab);

  const [filter, setFilter] = useState<'exclude' | 'include' | 'only'>('exclude');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<SessionSummary | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data: sessions = [], isLoading, refetch, isFetching } = useSessions(activeProfile, {
    limit: 100,
    archived: filter,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        (s.title || '').toLowerCase().includes(q) ||
        (s.preview || '').toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        (s.model || '').toLowerCase().includes(q),
    );
  }, [sessions, search]);

  const handlePinToggle = async (s: SessionSummary) => {
    setBusyId(s.id);
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      await wsPool.mutateSession(s.id, 'pin', { pinned: !s.pinned }, prof);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success(s.pinned ? '已取消置顶' : '已置顶到列表顶部');
    } catch (err) {
      toast.error(`置顶操作失败：${(err as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (s: SessionSummary) => {
    setBusyId(s.id);
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      await wsPool.mutateSession(s.id, 'archive', { archived: !s.archived }, prof);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success(s.archived ? '已恢复会话' : '已归档会话');
    } catch (err) {
      toast.error(`归档失败：${(err as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (s: SessionSummary) => {
    const ok = window.confirm(`确认永久删除会话「${s.title || s.id}」？此操作不可撤销。`);
    if (!ok) return;
    setBusyId(s.id);
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      await wsPool.deleteSession(s.id, prof);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('会话已删除');
    } catch (err) {
      toast.error(`删除失败：${(err as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = async (s: SessionSummary) => {
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      const data = await apiGet<unknown>(withProfile(`/api/sessions/${encodeURIComponent(s.id)}/export`, prof));
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hermes-session-${s.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('已导出 JSON');
    } catch (err) {
      toast.error(`导出失败：${(err as Error).message}`);
    }
  };

  const handleCleanEmpty = async () => {
    try {
      await apiDel(withProfile('/api/sessions/empty', activeProfile));
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('已清理所有空会话');
    } catch (err) {
      toast.error(`清理失败：${(err as Error).message}`);
    }
  };

  const handleRenameSave = async () => {
    if (!editing || !editTitle.trim()) return;
    try {
      const prof = editing.profile_name || editing.profile || activeProfile;
      await wsPool.mutateSession(editing.id, 'rename', { title: editTitle.trim() }, prof);
      setEditing(null);
      toast.success('重命名成功');
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (err) {
      toast.error(`重命名失败：${(err as Error).message}`);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">会话管理</h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              档案 @{activeProfile} · 共 {filtered.length} 个会话 · 置顶会话始终排在最前
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void handleCleanEmpty()}>
              清理空会话
            </Button>
            <Button variant="ghost" size="icon" onClick={() => void refetch()} title="刷新">
              <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            </Button>
            <Button variant="primary" size="sm" onClick={() => navigate('/chat')}>
              <MessageSquarePlus className="w-3.5 h-3.5" /> 新建会话
            </Button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="按标题、ID 或模型搜索会话…"
              className="w-full h-9 pl-10 pr-3 rounded-xl glass-card text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface-2)] p-1 border border-[var(--border-subtle)]">
            {(
              [
                { id: 'exclude', label: '活跃' },
                { id: 'include', label: '全部' },
                { id: 'only', label: '已归档' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  filter === opt.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Session List */}
        {isLoading && sessions.length === 0 ? (
          <div className="space-y-2.5">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <GlassCard>
            <EmptyState
              icon={<MessageSquare className="w-5 h-5" />}
              title="没有找到匹配的会话"
              description="尝试清空搜索词、切换筛选条件，或直接发起一段新对话。"
              action={
                <Button variant="primary" size="sm" onClick={() => navigate('/chat')}>
                  新建对话
                </Button>
              }
            />
          </GlassCard>
        ) : (
          <div className="space-y-2">
            {filtered.map((s, idx) => {
              const title = s.title || s.preview || s.id;
              const tokens = (s.input_tokens ?? 0) + (s.output_tokens ?? 0);
              const busy = busyId === s.id;
              return (
                <motion.div
                  key={s.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.015, 0.25) }}
                >
                  <GlassCard
                    padding="sm"
                    className="group flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between hover:border-[var(--border-strong)]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const prof = s.profile_name || s.profile || activeProfile;
                        openSessionTab({ id: s.id, title, profile: prof });
                        navigate(`/chat/${encodeURIComponent(s.id)}`);
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--accent-strong)] shrink-0">
                        {getInitials(title)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {s.pinned && <Pin className="w-3.5 h-3.5 text-[var(--accent-strong)] shrink-0" />}
                          <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{title}</span>
                          {s.archived && <Badge tone="neutral">已归档</Badge>}
                          {s.source && <Badge tone="neutral">{s.source}</Badge>}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2.5 text-[11px] text-[var(--text-muted)] flex-wrap">
                          <span className="tabular-nums">{s.message_count ?? 0} 条消息</span>
                          {tokens > 0 && <span className="tabular-nums">· {formatCompactNumber(tokens)} tokens</span>}
                          {s.model && <span>· {s.model}</span>}
                          <span className="tabular-nums">· {formatRelativeTime(s.updated_at ?? s.started_at)}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="ghost" size="icon" disabled={busy} onClick={() => void handlePinToggle(s)} title={s.pinned ? '取消置顶' : '置顶'}>
                        {s.pinned ? <PinOff className="w-3.5 h-3.5 text-[var(--accent-strong)]" /> : <Pin className="w-3.5 h-3.5" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={busy}
                        onClick={() => {
                          setEditing(s);
                          setEditTitle(title);
                        }}
                        title="重命名"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={busy} onClick={() => void handleExport(s)} title="导出 JSON">
                        <Download className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={busy} onClick={() => void handleArchive(s)} title={s.archived ? '取消归档' : '归档'}>
                        <Archive className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={busy} onClick={() => void handleDelete(s)} title="删除" className="hover:text-[var(--err)]">
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </GlassCard>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Rename Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="重命名会话"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button variant="primary" disabled={!editTitle.trim()} onClick={() => void handleRenameSave()}>保存</Button>
          </>
        }
      >
        <input
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleRenameSave();
          }}
          autoFocus
          className="w-full h-10 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
        />
      </Modal>
    </div>
  );
}
