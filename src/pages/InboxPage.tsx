import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCheck,
  Clock,
  Inbox as InboxIcon,
  Loader2,
  Mail,
  MailOpen,
  RefreshCw,
} from 'lucide-react';
import { useInbox, useProfiles } from '@/hooks/useGatewayQueries';
import { useUiStore } from '@/stores/uiStore';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { formatRelativeTime } from '@/lib/format';
import { getProfileDisplayName } from '@/lib/profiles';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

export function InboxPage() {
  const navigate = useNavigate();
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const { data: profiles = [] } = useProfiles();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const { data: inbox, isLoading, isFetching, refetch } = useInbox(activeProfile, 80);
  const items = inbox?.items ?? [];
  const unreadCount = inbox?.unread_count ?? 0;

  const visibleItems = useMemo(
    () => (filter === 'unread' ? items.filter((i) => i.unread) : items),
    [items, filter],
  );

  const activeProfileObj = profiles.find((p) => p.name === activeProfile);

  const handleOpenItem = async (sessionId: string, unread: boolean) => {
    if (unread) {
      void wsPool
        .markInboxRead(sessionId, true, activeProfile)
        .then(() => queryClient.invalidateQueries({ queryKey: ['inbox'] }))
        .catch(() => undefined);
    }
    navigate(`/chat/${encodeURIComponent(sessionId)}`);
  };

  const handleToggleRead = async (sessionId: string, currentlyUnread: boolean) => {
    setBusyId(sessionId);
    try {
      await wsPool.markInboxRead(sessionId, currentlyUnread, activeProfile);
      await queryClient.invalidateQueries({ queryKey: ['inbox'] });
    } catch (err) {
      toast.error(`状态更新失败：${(err as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    const unreadItems = items.filter((i) => i.unread);
    if (unreadItems.length === 0) return;
    setMarkingAll(true);
    try {
      await Promise.all(
        unreadItems.map((i) => wsPool.markInboxRead(i.session_id, true, activeProfile).catch(() => undefined)),
      );
      await queryClient.invalidateQueries({ queryKey: ['inbox'] });
      toast.success(`已将 ${unreadItems.length} 条通知标为已读`);
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Header */}
      <header className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]/70 px-5 sm:px-8 py-4">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] shrink-0">
              <InboxIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                  定时收件箱 (Inbox)
                </h1>
                {unreadCount > 0 && <Badge tone="ok">{unreadCount} 未读</Badge>}
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                Hermes 1.0.0 定时任务与后台例行执行结果汇总 · 点开即可直接回复续聊
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-[var(--bg-surface-2)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={cn(
                  'rounded-[10px] px-3 py-1 font-medium transition-colors cursor-pointer',
                  filter === 'all'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                )}
              >
                全部 ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('unread')}
                className={cn(
                  'rounded-[10px] px-3 py-1 font-medium transition-colors cursor-pointer',
                  filter === 'unread'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
                )}
              >
                未读 ({unreadCount})
              </button>
            </div>

            {unreadCount > 0 && (
              <Button variant="secondary" size="xs" loading={markingAll} onClick={() => void handleMarkAllRead()}>
                <CheckCheck className="w-3.5 h-3.5" />
                全部已读
              </Button>
            )}

            <Button variant="ghost" size="icon" onClick={() => void refetch()} title="刷新收件箱">
              <RefreshCw className={cn('w-3.5 h-3.5', isFetching && 'animate-spin')} />
            </Button>
          </div>
        </div>

        {/* Profile Filter Pills */}
        {profiles.length > 1 && (
          <div className="mx-auto mt-3 flex max-w-4xl items-center gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden">
            {profiles.map((p) => {
              const active = p.name === activeProfile;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => setActiveProfile(p.name)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all shrink-0 cursor-pointer',
                    active
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
                  )}
                >
                  <BotAvatar name={p.name} profile={p} size={16} />
                  <span>{getProfileDisplayName(p)}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-5">
        <div className="mx-auto max-w-4xl space-y-2.5">
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 shadow-[var(--shadow-card)]">
              <EmptyState
                icon={<InboxIcon className="w-6 h-6" />}
                title={filter === 'unread' ? '当前没有未读的定时执行结果' : '收件箱暂时为空'}
                description={`智能体「${getProfileDisplayName(activeProfileObj, activeProfile)}」的定时任务若配置了投递至 Inbox，运行完成后会自动归档到这里，点击即可转成普通对话继续追问。`}
                action={
                  <Button variant="secondary" size="sm" onClick={() => navigate('/tools/cron')}>
                    <Clock className="w-3.5 h-3.5" />
                    前往定时任务管理
                  </Button>
                }
              />
            </div>
          ) : (
            visibleItems.map((item) => (
              <div
                key={item.session_id}
                onClick={() => void handleOpenItem(item.session_id, item.unread)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleOpenItem(item.session_id, item.unread);
                  }
                }}
                className={cn(
                  'group relative flex items-start gap-3.5 rounded-2xl border p-4 transition-all cursor-pointer shadow-[var(--shadow-card)]',
                  item.unread
                    ? 'border-[var(--accent-border)] bg-[var(--bg-surface)] hover:border-[var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]',
                )}
              >
                <div className="relative mt-0.5 shrink-0">
                  <BotAvatar
                    name={activeProfile}
                    profile={activeProfileObj}
                    size={34}
                    state={item.running ? 'working' : 'idle'}
                  />
                  {item.unread && (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg-surface)]" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={cn(
                          'truncate text-[14px] tracking-tight',
                          item.unread ? 'font-semibold text-[var(--text-primary)]' : 'font-medium text-[var(--text-primary)]',
                        )}
                      >
                        {item.job_name || item.job_id || '定时例行任务'}
                      </span>
                      {item.running && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ok-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ok)] shrink-0">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          执行中
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                      {formatRelativeTime(item.delivered_at)}
                    </span>
                  </div>

                  <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                    {item.preview || '点击打开查看完整执行日志与结果…'}
                  </p>
                </div>

                <div
                  className="flex items-center gap-1 shrink-0 self-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={busyId === item.session_id}
                    onClick={() => void handleToggleRead(item.session_id, item.unread)}
                    title={item.unread ? '标记为已读' : '标记为未读'}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {item.unread ? <MailOpen className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
                  </button>
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all">
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
