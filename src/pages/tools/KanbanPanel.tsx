import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DndContext, PointerSensor, useSensor, useSensors, useDraggable, useDroppable, type DragEndEvent } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Kanban, MessageSquare, Play, Plus, RefreshCw, Send, Trash2, Users } from 'lucide-react';
import { apiDel, apiGet, apiPatch, apiPost, withProfile } from '@/lib/api';
import { asList, formatRelativeTime } from '@/lib/format';
import { useUiStore } from '@/stores/uiStore';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorBanner, Skeleton } from '@/components/ui/EmptyState';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

interface KanbanTask {
  id: string;
  title: string;
  body?: string;
  status: string;
  assignee?: string | null;
  priority?: number;
  comment_count?: number;
  updated_at?: number | string;
}

interface KanbanColumn {
  name: string;
  label?: string;
  tasks: KanbanTask[];
}

const COL_LABELS: Record<string, string> = {
  triage: '待分诊',
  todo: '待办',
  scheduled: '已排期',
  ready: '就绪',
  running: '运行中',
  blocked: '阻塞',
  review: '待验收',
  done: '已完成',
};

function DraggableTaskCard({ task, onOpen }: { task: KanbanTask; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id, data: { task } });
  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      onClick={onOpen}
      className={cn(
        'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-left transition-all cursor-grab active:cursor-grabbing hover:border-[var(--border-strong)]',
        isDragging && 'opacity-70 shadow-lg rotate-[1deg] z-30',
      )}
    >
      <div className="text-[13px] font-medium text-[var(--text-primary)] leading-snug line-clamp-2">{task.title}</div>
      {task.body && <p className="mt-1 text-[11.5px] text-[var(--text-muted)] line-clamp-2">{task.body}</p>}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <div className="flex items-center gap-1.5 min-w-0">
          {task.assignee && (
            <>
              <BotAvatar name={task.assignee} size={16} />
              <span className="truncate">{task.assignee}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {(task.comment_count ?? 0) > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <MessageSquare className="w-3 h-3" /> {task.comment_count}
            </span>
          )}
          {typeof task.priority === 'number' && task.priority > 0 && (
            <Badge tone={task.priority >= 3 ? 'err' : task.priority === 2 ? 'warn' : 'neutral'}>P{task.priority}</Badge>
          )}
        </div>
      </div>
    </div>
  );
}

function DroppableColumn({ col, onOpenTask }: { col: KanbanColumn; onOpenTask: (t: KanbanTask) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.name });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex w-72 shrink-0 flex-col rounded-2xl border bg-[var(--bg-sidebar)] p-2.5 transition-colors',
        isOver ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-subtle)]',
      )}
    >
      <div className="flex items-center justify-between px-1.5 pb-2.5">
        <span className="text-xs font-semibold text-[var(--text-primary)]">{COL_LABELS[col.name] || col.label || col.name}</span>
        <span className="rounded-full bg-[var(--bg-surface-2)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] tabular-nums">
          {col.tasks.length}
        </span>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto min-h-[120px] max-h-[calc(100vh-220px)] pr-0.5">
        {col.tasks.map((t) => (
          <DraggableTaskCard key={t.id} task={t} onOpen={() => onOpenTask(t)} />
        ))}
      </div>
    </div>
  );
}

export function KanbanPanel() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const { data: profiles = [] } = useProfiles();
  const [boardSlug, setBoardSlug] = useState('default');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newAssignee, setNewAssignee] = useState('');
  const [newTriage, setNewTriage] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [saving, setSaving] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const { data: boardsData, isLoading: boardsLoading, error: boardsError, refetch: refetchBoards } = useQuery({
    queryKey: ['kanban-boards', activeProfile],
    queryFn: () => apiGet<{ boards?: Array<{ slug: string; name: string; total?: number }>; current?: string }>(withProfile('/api/plugins/kanban/boards', activeProfile)),
    staleTime: 30_000,
  });

  const boards = boardsData?.boards ?? [];
  const activeBoard = boards.some((b) => b.slug === boardSlug) ? boardSlug : boardsData?.current || boards[0]?.slug || 'default';

  const { data: boardData, isLoading: boardLoading, refetch: refetchBoard, isFetching } = useQuery({
    queryKey: ['kanban-board', activeBoard, activeProfile],
    queryFn: () => apiGet<{ columns?: KanbanColumn[] }>(withProfile(`/api/plugins/kanban/board?board=${encodeURIComponent(activeBoard)}`, activeProfile)),
    enabled: !boardsError,
    staleTime: 15_000,
  });

  const { data: workersData } = useQuery({
    queryKey: ['kanban-workers', activeBoard, activeProfile],
    queryFn: () => apiGet<any>(withProfile(`/api/plugins/kanban/workers/active?board=${encodeURIComponent(activeBoard)}`, activeProfile)),
    enabled: !boardsError,
    staleTime: 15_000,
  });

  const { data: taskDetail, refetch: refetchDetail } = useQuery({
    queryKey: ['kanban-task', selectedTaskId, activeBoard, activeProfile],
    queryFn: () => apiGet<any>(withProfile(`/api/plugins/kanban/tasks/${encodeURIComponent(selectedTaskId!)}?board=${encodeURIComponent(activeBoard)}`, activeProfile)),
    enabled: Boolean(selectedTaskId),
  });

  const columns: KanbanColumn[] = useMemo(() => boardData?.columns ?? [], [boardData]);
  const activeWorkers = asList<any>(workersData, 'workers', 'active', 'items');

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const taskId = String(active.id);
    const targetCol = String(over.id);
    const task = (active.data.current as any)?.task as KanbanTask | undefined;
    if (!task || task.status === targetCol) return;
    try {
      await apiPatch(withProfile(`/api/plugins/kanban/tasks/${encodeURIComponent(taskId)}?board=${encodeURIComponent(activeBoard)}`, activeProfile), {
        status: targetCol,
      });
      await refetchBoard();
      toast.success(`已移至「${COL_LABELS[targetCol] || targetCol}」`);
    } catch (err) {
      toast.error(`移动失败：${(err as Error).message}`);
    }
  };

  const handleCreateTask = async () => {
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      await apiPost(withProfile(`/api/plugins/kanban/tasks?board=${encodeURIComponent(activeBoard)}`, activeProfile), {
        title: newTitle.trim(),
        body: newBody.trim() || undefined,
        assignee: newAssignee || undefined,
        triage: newTriage,
        priority: 1,
      });
      setNewTitle('');
      setNewBody('');
      setCreateOpen(false);
      await refetchBoard();
      toast.success('已创建任务卡片');
    } catch (err) {
      toast.error(`创建失败：${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDispatch = async () => {
    try {
      await apiPost(withProfile(`/api/plugins/kanban/dispatch?board=${encodeURIComponent(activeBoard)}`, activeProfile), {});
      await refetchBoard();
      toast.success('已触发智能体调度派发');
    } catch (err) {
      toast.error(`调度失败：${(err as Error).message}`);
    }
  };

  const handleAddComment = async () => {
    if (!selectedTaskId || !commentText.trim()) return;
    try {
      await apiPost(withProfile(`/api/plugins/kanban/tasks/${encodeURIComponent(selectedTaskId)}/comments?board=${encodeURIComponent(activeBoard)}`, activeProfile), {
        body: commentText.trim(),
      });
      setCommentText('');
      await refetchDetail();
      toast.success('已发表评论');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleDeleteTask = async (id: string) => {
    if (!window.confirm('确认删除这张任务卡片？')) return;
    try {
      await apiDel(withProfile(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}?board=${encodeURIComponent(activeBoard)}`, activeProfile));
      setSelectedTaskId(null);
      await refetchBoard();
      toast.success('已删除任务');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (boardsError) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <ErrorBanner message={`官方看板插件暂不可用：${(boardsError as Error).message}`} onRetry={() => void refetchBoards()} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          {boards.map((b) => (
            <button
              key={b.slug}
              type="button"
              onClick={() => setBoardSlug(b.slug)}
              className={cn(
                'rounded-lg px-3 py-1 text-xs font-medium transition-colors cursor-pointer',
                activeBoard === b.slug
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
              )}
            >
              {b.name} {typeof b.total === 'number' ? `(${b.total})` : ''}
            </button>
          ))}
          {activeWorkers.length > 0 && (
            <Badge tone="ok" dot>
              <Users className="w-3 h-3" /> {activeWorkers.length} 个运行中 Worker
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void handleDispatch()}>
            <Play className="w-3.5 h-3.5" /> 派发任务
          </Button>
          <Button variant="ghost" size="icon" onClick={() => void refetchBoard()}>
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> 新建任务
          </Button>
        </div>
      </div>

      {/* Drag & Drop Columns */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-5">
        {boardsLoading || boardLoading ? (
          <div className="flex gap-4">
            <Skeleton className="h-96 w-72 shrink-0" />
            <Skeleton className="h-96 w-72 shrink-0" />
            <Skeleton className="h-96 w-72 shrink-0" />
          </div>
        ) : columns.length === 0 ? (
          <EmptyState icon={<Kanban className="w-5 h-5" />} title="看板为空" description="点击右上角「新建任务」创建第一张协作卡片。" />
        ) : (
          <DndContext sensors={sensors} onDragEnd={(e) => void handleDragEnd(e)}>
            <div className="flex h-full gap-3.5">
              {columns.map((col) => (
                <DroppableColumn key={col.name} col={col} onOpenTask={(t) => setSelectedTaskId(t.id)} />
              ))}
            </div>
          </DndContext>
        )}
      </div>

      {/* Create Task Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新建看板任务"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>取消</Button>
            <Button variant="primary" loading={saving} disabled={!newTitle.trim()} onClick={() => void handleCreateTask()}>
              创建
            </Button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">任务标题</label>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="例如：巡检每日异常日志"
              autoFocus
              className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">详细说明</label>
            <textarea
              rows={3}
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="输入任务背景与验收标准…"
              className="w-full rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-3 text-sm focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">指派智能体</label>
            <Select
              value={newAssignee}
              onChange={setNewAssignee}
              variant="panel"
              className="w-full rounded-xl"
              options={[
                { value: '', label: '自动分配' },
                ...profiles.map((p) => ({
                  value: p.name,
                  label: `${p.display_name || p.name} (@${p.name})`,
                })),
              ]}
            />
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={newTriage} onChange={(e) => setNewTriage(e.target.checked)} />
            <span>先放入「待分诊 (Triage)」列</span>
          </label>
        </div>
      </Modal>

      {/* Task Detail Drawer */}
      <Modal
        open={Boolean(selectedTaskId)}
        onClose={() => setSelectedTaskId(null)}
        variant="drawer"
        title={taskDetail?.task?.title || taskDetail?.title || '任务详情'}
        subtitle={selectedTaskId || ''}
        footer={
          selectedTaskId && (
            <Button variant="danger" size="sm" onClick={() => void handleDeleteTask(selectedTaskId)}>
              <Trash2 className="w-3.5 h-3.5" /> 删除任务
            </Button>
          )
        }
      >
        {!taskDetail ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap gap-2">
              <Badge tone="accent">{COL_LABELS[taskDetail.task?.status ?? taskDetail.status] || taskDetail.task?.status || taskDetail.status}</Badge>
              {(taskDetail.task?.assignee || taskDetail.assignee) && (
                <Badge tone="neutral">指派: {taskDetail.task?.assignee || taskDetail.assignee}</Badge>
              )}
            </div>
            {(taskDetail.task?.body || taskDetail.body) && (
              <div className="rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-3.5 whitespace-pre-wrap text-sm leading-relaxed">
                {taskDetail.task?.body || taskDetail.body}
              </div>
            )}

            {/* Comments */}
            <div className="space-y-2.5">
              <div className="font-semibold text-[var(--text-primary)]">
                评论记录 ({asList(taskDetail.comments).length})
              </div>
              <div className="space-y-2">
                {asList<any>(taskDetail.comments).map((c, i) => (
                  <div key={c.id ?? i} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1">
                      <span className="font-medium text-[var(--text-primary)]">{c.author || '用户'}</span>
                      <span>{formatRelativeTime(c.created_at)}</span>
                    </div>
                    <div className="whitespace-pre-wrap text-[var(--text-secondary)]">{c.body || c.text}</div>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddComment();
                  }}
                  placeholder="写一条评论…"
                  className="flex-1 h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-xs focus:outline-none focus:border-[var(--border-strong)]"
                />
                <Button variant="primary" size="sm" disabled={!commentText.trim()} onClick={() => void handleAddComment()}>
                  <Send className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
