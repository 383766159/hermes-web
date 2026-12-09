import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Archive, Download, RefreshCw, RotateCw, ShieldAlert, Stethoscope, Trash2 } from 'lucide-react';
import { useGatewayStatus, useSystemStats } from '@/hooks/useGatewayQueries';
import { apiGet, apiGetBlob, apiPost } from '@/lib/api';
import { asList, formatBytes, formatUptime, stripAnsi } from '@/lib/format';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { toast } from 'sonner';

export function SystemSettingsPanel() {
  const { data: status, refetch: refetchStatus } = useGatewayStatus();
  const { data: stats, refetch: refetchStats } = useSystemStats();

  const [actionName, setActionName] = useState<string | null>(null);
  const [actionRunning, setActionRunning] = useState(false);
  const [actionExit, setActionExit] = useState<number | null>(null);
  const [actionLines, setActionLines] = useState<string[]>([]);
  const [backupArchive, setBackupArchive] = useState<string | null>(null);

  const { data: checkpoints, refetch: refetchCp } = useQuery({
    queryKey: ['ops-checkpoints'],
    queryFn: () => apiGet<{ sessions?: any[]; total_bytes?: number }>('/api/ops/checkpoints'),
  });

  const { data: hooksRes } = useQuery({
    queryKey: ['ops-hooks'],
    queryFn: () => apiGet<any>('/api/ops/hooks'),
  });

  const { data: updateCheck, refetch: checkUpdate, isFetching: checkingUpdate } = useQuery({
    queryKey: ['hermes-update-check'],
    queryFn: () => apiGet<any>('/api/hermes/update/check'),
    enabled: false,
  });

  // Poll background ops action (doctor / security-audit / backup)
  useEffect(() => {
    if (!actionName || !actionRunning) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiGet<{ running?: boolean; exit_code?: number | null; lines?: string[] }>(
          `/api/actions/${encodeURIComponent(actionName)}/status?lines=400`,
        );
        setActionLines((res?.lines ?? []).map((l) => stripAnsi(l)));
        if (res?.running === false) {
          setActionRunning(false);
          setActionExit(res.exit_code ?? 0);
        }
      } catch {
        setActionRunning(false);
      }
    }, 1200);
    return () => clearInterval(timer);
  }, [actionName, actionRunning]);

  const startOpsAction = async (endpoint: string, label: string) => {
    try {
      const res = await apiPost<{ name?: string; archive?: string }>(endpoint, {});
      const name = res?.name || endpoint.split('/').pop() || 'action';
      if (res?.archive) setBackupArchive(res.archive);
      setActionName(name);
      setActionRunning(true);
      setActionExit(null);
      setActionLines([`已启动 ${label}…`]);
      toast.info(`正在执行 ${label}`);
    } catch (err) {
      toast.error(`执行失败：${(err as Error).message}`);
    }
  };

  const downloadBackup = async () => {
    if (!backupArchive) return;
    try {
      const { blob } = await apiGetBlob(`/api/ops/backup/download?archive=${encodeURIComponent(backupArchive)}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backupArchive;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const restartGateway = async () => {
    if (!window.confirm('重启网关会短暂断开当前 WebSocket 与消息通道连接，确认继续？')) return;
    try {
      await apiPost('/api/gateway/restart', {});
      toast.success('已下发网关重启指令');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const pruneCheckpoints = async () => {
    if (!window.confirm('确认清理所有检查点？此操作不可恢复。')) return;
    try {
      await apiPost('/api/ops/checkpoints/prune', {});
      await refetchCp();
      toast.success('检查点已清理');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const hooks = asList<any>(hooksRes, 'hooks', 'items');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">系统与运维诊断</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            主机实时资源监控、网关生命周期控制、Doctor 体检、安全审计与备份管理
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={() => { void refetchStatus(); void refetchStats(); }}>
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Host Telemetry */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: 'CPU', pct: stats?.cpu_percent ?? 0, sub: `${stats?.cpu_count ?? '—'} 核 · ${stats?.hostname || 'VPS'}` },
          {
            label: '内存',
            pct: stats?.memory?.percent ?? 0,
            sub: stats?.memory ? `${formatBytes(stats.memory.used)} / ${formatBytes(stats.memory.total)}` : '—',
          },
          {
            label: '磁盘',
            pct: stats?.disk?.percent ?? status?.disk?.used_percent ?? 0,
            sub: stats?.disk ? `${formatBytes(stats.disk.used)} / ${formatBytes(stats.disk.total)}` : '—',
          },
        ].map((g) => (
          <GlassCard key={g.label} padding="sm" className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">{g.label}</span>
              <span className="font-bold tabular-nums">{g.pct.toFixed(1)}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, g.pct))}%` }}
              />
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">{g.sub}</div>
          </GlassCard>
        ))}
      </div>

      {/* Controls & Diagnostics */}
      <GlassCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="w-4 h-4 text-[var(--text-muted)]" />
            <span>运行诊断与网关控制</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <span>版本 v{status?.version || '1.0.0'}</span>
            <span>· 运行时长 {formatUptime(stats?.uptime_seconds)}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => void startOpsAction('/api/ops/doctor', 'Doctor 体检')}>
            <Stethoscope className="w-3.5 h-3.5" /> 运行 Doctor 体检
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void startOpsAction('/api/ops/security-audit', '安全审计')}>
            <ShieldAlert className="w-3.5 h-3.5" /> 安全审计
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void startOpsAction('/api/ops/backup', '创建备份')}>
            <Archive className="w-3.5 h-3.5" /> 创建全量备份
          </Button>
          {backupArchive && (
            <Button variant="primary" size="sm" onClick={() => void downloadBackup()}>
              <Download className="w-3.5 h-3.5" /> 下载备份
            </Button>
          )}
          <Button variant="secondary" size="sm" loading={checkingUpdate} onClick={() => void checkUpdate()}>
            检查版本更新
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              try {
                await apiPost('/api/hermes/update/cancel', {});
                toast.success('已取消等待中的优雅重启/更新');
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            取消等待更新
          </Button>
          <Button variant="danger" size="sm" onClick={() => void restartGateway()}>
            <RotateCw className="w-3.5 h-3.5" /> 重启网关
          </Button>
        </div>

        {updateCheck && (
          <div className="rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-3 text-xs">
            版本检查结果：<span className="font-mono-code">{JSON.stringify(updateCheck)}</span>
          </div>
        )}

        {actionLines.length > 0 && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--code-bg)] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2 text-xs">
              <span className="font-mono-code font-medium">action: {actionName}</span>
              <Badge tone={actionRunning ? 'warn' : actionExit === 0 ? 'ok' : 'warn'}>
                {actionRunning ? '执行中…' : `完成 (exit ${actionExit ?? 0})`}
              </Badge>
            </div>
            <pre className="max-h-72 overflow-auto p-3.5 text-[11.5px] font-mono-code leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
              {actionLines.join('\n')}
            </pre>
          </div>
        )}
      </GlassCard>

      {/* Checkpoints & Hooks */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
        <GlassCard className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">文件系统检查点</span>
            <Badge tone="neutral">{formatBytes(checkpoints?.total_bytes ?? 0)}</Badge>
          </div>
          <p className="text-[var(--text-secondary)]">
            当前包含 {(checkpoints?.sessions ?? []).length} 个会话的文件系统回滚检查点。
          </p>
          <Button variant="danger" size="xs" onClick={() => void pruneCheckpoints()}>
            <Trash2 className="w-3 h-3" /> 清理旧检查点
          </Button>
        </GlassCard>

        <GlassCard className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Shell Hooks</span>
            <Badge tone="neutral">{hooks.length} 个</Badge>
          </div>
          {hooks.length === 0 ? (
            <p className="text-[var(--text-muted)]">暂未配置自定义 Shell Hook。</p>
          ) : (
            <div className="space-y-1.5">
              {hooks.map((h: any, i: number) => (
                <div key={h.name || i} className="rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5 font-mono-code">
                  {h.name || h.event || JSON.stringify(h)}
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
