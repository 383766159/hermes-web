import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Pause, Play, Plus, RefreshCw, Sparkles, Trash2, Zap } from 'lucide-react';
import { apiDel, apiGet, apiPost } from '@/lib/api';
import { asList, formatRelativeTime } from '@/lib/format';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { toast } from 'sonner';

export function CronPanel() {
  const [tab, setTab] = useState<'jobs' | 'blueprints'>('jobs');
  const [createOpen, setCreateOpen] = useState(false);
  const [bpModal, setBpModal] = useState<any | null>(null);
  const [bpValues, setBpValues] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState('0 9 * * *');
  const [prompt, setPrompt] = useState('');
  const [deliver, setDeliver] = useState('local');
  const [busy, setBusy] = useState(false);

  const { data: jobs = [], isLoading: jobsLoading, refetch: refetchJobs, isFetching } = useQuery({
    queryKey: ['cron-jobs'],
    queryFn: async () => asList<any>(await apiGet('/api/cron/jobs'), 'jobs'),
    staleTime: 20_000,
  });

  const { data: blueprints = [], isLoading: bpLoading } = useQuery({
    queryKey: ['cron-blueprints'],
    queryFn: async () => asList<any>(await apiGet('/api/cron/blueprints'), 'blueprints', 'items'),
    staleTime: 120_000,
  });

  const { data: targets = [] } = useQuery({
    queryKey: ['cron-delivery-targets'],
    queryFn: async () => asList<any>(await apiGet('/api/cron/delivery-targets'), 'targets', 'delivery_targets'),
    staleTime: 120_000,
  });

  const handleCreate = async () => {
    if (!prompt.trim() || !schedule.trim()) return;
    setBusy(true);
    try {
      await apiPost('/api/cron/jobs', {
        name: name.trim() || '新建定时任务',
        schedule: schedule.trim(),
        prompt: prompt.trim(),
        deliver: deliver || 'local',
      });
      setCreateOpen(false);
      setName('');
      setPrompt('');
      await refetchJobs();
      toast.success('已创建定时任务');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleInstantiateBlueprint = async () => {
    if (!bpModal) return;
    setBusy(true);
    try {
      await apiPost('/api/cron/blueprints/instantiate', {
        blueprint: bpModal.key,
        values: bpValues,
      });
      setBpModal(null);
      await refetchJobs();
      setTab('jobs');
      toast.success(`已从蓝图「${bpModal.title}」创建任务`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleJob = async (job: any) => {
    try {
      await apiPost(`/api/cron/jobs/${encodeURIComponent(job.id)}/${job.enabled ? 'pause' : 'resume'}`);
      await refetchJobs();
      toast.success(job.enabled ? '已暂停' : '已恢复');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const triggerJob = async (job: any) => {
    try {
      await apiPost(`/api/cron/jobs/${encodeURIComponent(job.id)}/trigger`);
      toast.success(`已触发「${job.name || job.id}」`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const deleteJob = async (job: any) => {
    if (!window.confirm(`确认删除定时任务「${job.name || job.id}」？`)) return;
    try {
      await apiDel(`/api/cron/jobs/${encodeURIComponent(job.id)}`);
      await refetchJobs();
      toast.success('已删除任务');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface-2)] p-1">
            <button
              type="button"
              onClick={() => setTab('jobs')}
              className={`rounded-lg px-3 py-1 text-xs font-medium cursor-pointer ${tab === 'jobs' ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
            >
              任务列表 ({jobs.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('blueprints')}
              className={`rounded-lg px-3 py-1 text-xs font-medium cursor-pointer ${tab === 'blueprints' ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
            >
              自动化蓝图 ({blueprints.length})
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => void refetchJobs()}>
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> 新建定时任务
            </Button>
          </div>
        </div>

        {tab === 'jobs' ? (
          jobsLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : jobs.length === 0 ? (
            <GlassCard>
              <EmptyState
                icon={<Clock className="w-5 h-5" />}
                title="还没有定时任务"
                description="你可以自定义 Cron 表达式，或者切换到「自动化蓝图」一键套用 16 套官方预设。"
                action={<Button variant="primary" size="sm" onClick={() => setTab('blueprints')}>浏览蓝图</Button>}
              />
            </GlassCard>
          ) : (
            <div className="space-y-2.5">
              {jobs.map((job: any) => (
                <GlassCard key={job.id} padding="sm" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{job.name || job.id}</span>
                      <Badge tone={job.enabled ? 'ok' : 'neutral'}>{job.enabled ? '运行中' : '已暂停'}</Badge>
                      <span className="font-mono-code text-xs text-[var(--text-muted)]">{job.schedule_display || job.schedule?.expr}</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{job.prompt}</p>
                    <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap gap-3">
                      <span>投递：{job.deliver || 'local'}</span>
                      {job.next_run_at && <span>下次：{formatRelativeTime(job.next_run_at)}</span>}
                      {job.last_run_at && <span>上次：{formatRelativeTime(job.last_run_at)} ({job.last_status || 'ok'})</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button variant="secondary" size="xs" onClick={() => void toggleJob(job)}>
                      {job.enabled ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      {job.enabled ? '暂停' : '恢复'}
                    </Button>
                    <Button variant="secondary" size="xs" onClick={() => void triggerJob(job)}>
                      <Zap className="w-3 h-3" /> 运行
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => void deleteJob(job)} className="hover:text-[var(--err)]">
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </GlassCard>
              ))}
            </div>
          )
        ) : bpLoading ? (
          <Skeleton className="h-60 w-full" />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {blueprints.map((bp: any) => (
              <GlassCard
                key={bp.key}
                interactive
                padding="sm"
                onClick={() => {
                  const init: Record<string, string> = {};
                  for (const f of bp.fields ?? []) init[f.name] = String(f.default ?? '');
                  setBpValues(init);
                  setBpModal(bp);
                }}
                className="flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-sm font-semibold">{bp.title}</span>
                    {bp.category && <Badge tone="neutral">{bp.category}</Badge>}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">{bp.description}</p>
                </div>
                <div className="mt-3 pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span className="font-mono-code truncate">{bp.scheduleHuman || bp.schedule}</span>
                  <span className="inline-flex items-center gap-1 text-[var(--accent)] font-medium shrink-0">
                    <Sparkles className="w-3 h-3" /> 使用
                  </span>
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </div>

      {/* Create Job Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新建定时任务"
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>取消</Button>
            <Button variant="primary" loading={busy} disabled={!prompt.trim() || !schedule.trim()} onClick={() => void handleCreate()}>
              创建任务
            </Button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">任务名称</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="每日早报" className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm" />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">调度表达式（Cron 或自然语言如 every 30m）</label>
            <input value={schedule} onChange={(e) => setSchedule(e.target.value)} className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm font-mono-code" />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">执行指令 (Prompt)</label>
            <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="汇总今天的重要消息与待办…" className="w-full rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-3 text-sm" />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">投递目标</label>
            <Select
              value={deliver}
              onChange={setDeliver}
              variant="panel"
              className="w-full rounded-xl"
              options={[
                { value: 'local', label: 'local（本地）' },
                ...targets.map((t: any) => {
                  const val = typeof t === 'string' ? t : t.value || t.id || t.target;
                  const label = typeof t === 'string' ? t : t.label || t.name || val;
                  return { value: String(val), label: String(label) };
                }),
              ]}
            />
          </div>
        </div>
      </Modal>

      {/* Blueprint Instantiate Modal */}
      <Modal
        open={Boolean(bpModal)}
        onClose={() => setBpModal(null)}
        title={bpModal?.title || '套用蓝图'}
        subtitle={bpModal?.description}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBpModal(null)}>取消</Button>
            <Button variant="primary" loading={busy} onClick={() => void handleInstantiateBlueprint()}>一键创建任务</Button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          {(bpModal?.fields ?? []).map((f: any) => {
            const opts = typeof f.options === 'string' ? f.options.split(/\s+/).filter(Boolean) : Array.isArray(f.options) ? f.options : [];
            return (
              <div key={f.name}>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">{f.label || f.name}</label>
                {f.type === 'enum' && opts.length > 0 ? (
                  <Select
                    value={bpValues[f.name] ?? ''}
                    onChange={(val) => setBpValues((p) => ({ ...p, [f.name]: val }))}
                    variant="panel"
                    className="w-full rounded-xl"
                    options={opts.map((o: string) => ({ value: o, label: o }))}
                  />
                ) : (
                  <input
                    type={f.type === 'time' ? 'time' : 'text'}
                    value={bpValues[f.name] ?? ''}
                    onChange={(e) => setBpValues((p) => ({ ...p, [f.name]: e.target.value }))}
                    className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm"
                  />
                )}
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
