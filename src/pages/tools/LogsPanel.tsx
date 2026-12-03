import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Pause, Play, RefreshCw, Search } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { stripAnsi } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/EmptyState';

const LOG_FILES = ['agent', 'gateway', 'errors', 'mcp', 'handoff', 'update', 'gui', 'desktop'] as const;
const LEVELS = ['', 'DEBUG', 'INFO', 'WARNING', 'ERROR'] as const;

export function LogsPanel() {
  const [file, setFile] = useState<string>('agent');
  const [level, setLevel] = useState<string>('');
  const [search, setSearch] = useState('');
  const [linesCount, setLinesCount] = useState(300);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const parentRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['logs', file, level, search, linesCount],
    queryFn: () => {
      const qs = new URLSearchParams({ file, lines: String(linesCount) });
      if (level) qs.set('level', level);
      if (search.trim()) qs.set('search', search.trim());
      return apiGet<{ file: string; lines: string[] }>(`/api/logs?${qs.toString()}`);
    },
    refetchInterval: autoRefresh ? 5000 : false,
    staleTime: 5_000,
  });

  const cleanLines = useMemo(
    () => (data?.lines ?? []).map((l) => stripAnsi(l).replace(/\r?\n$/, '')),
    [data],
  );

  const virtualizer = useVirtualizer({
    count: cleanLines.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 22,
    overscan: 20,
  });

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] px-5 py-3 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          {LOG_FILES.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFile(f)}
              className={`rounded-lg px-2.5 py-1 text-xs font-mono-code cursor-pointer transition-colors ${
                file === f ? 'bg-[var(--bg-active)] font-semibold text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选关键词…"
              className="h-8 w-44 pl-8 pr-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <Select
            value={level}
            onChange={setLevel}
            size="sm"
            variant="panel"
            className="w-28"
            options={LEVELS.map((l) => ({ value: l, label: l || '全部级别' }))}
          />
          <Select
            value={String(linesCount)}
            onChange={(val) => setLinesCount(Number(val))}
            size="sm"
            variant="panel"
            className="w-24"
            options={[
              { value: '150', label: '150 行' },
              { value: '300', label: '300 行' },
              { value: '600', label: '600 行' },
            ]}
          />
          <Button variant={autoRefresh ? 'primary' : 'secondary'} size="xs" onClick={() => setAutoRefresh((v) => !v)}>
            {autoRefresh ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {autoRefresh ? '停止追踪' : '自动刷新'}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => void refetch()}>
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Virtualized Log Stream */}
      <div ref={parentRef} className="flex-1 overflow-auto bg-[var(--code-bg)] p-4 font-mono-code text-[12px] leading-[22px]">
        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : cleanLines.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">当前日志文件暂无匹配内容</div>
        ) : (
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map((vRow) => {
              const line = cleanLines[vRow.index];
              const isErr = /\b(ERROR|CRITICAL|Traceback|Exception)\b/.test(line);
              const isWarn = /\b(WARN|WARNING)\b/.test(line);
              return (
                <div
                  key={vRow.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className={`whitespace-pre overflow-hidden text-ellipsis ${
                    isErr
                      ? 'text-[var(--err)]'
                      : isWarn
                        ? 'text-[var(--warn)]'
                        : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <span className="inline-block w-9 select-none text-[var(--text-muted)] opacity-50">{vRow.index + 1}</span>
                  {line}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
