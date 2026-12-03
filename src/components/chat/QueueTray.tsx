import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Compass,
  Layers,
  Paperclip,
  PauseCircle,
  Pencil,
  Play,
  X,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type { QueuedMessage } from '@/stores/queueStore';

interface QueueTrayProps<TAtt = any> {
  items: QueuedMessage<TAtt>[];
  busy: boolean;
  parked: boolean;
  canSteer?: boolean;
  onInterruptNow: (item: QueuedMessage<TAtt>) => void;
  onSteerNow?: (item: QueuedMessage<TAtt>) => void;
  onEdit: (item: QueuedMessage<TAtt>) => void;
  onRemove: (id: string) => void;
  onResume: () => void;
  onClearAll?: () => void;
}

export function QueueTray<TAtt = any>({
  items,
  busy,
  parked,
  canSteer = false,
  onInterruptNow,
  onSteerNow,
  onEdit,
  onRemove,
  onResume,
  onClearAll,
}: QueueTrayProps<TAtt>) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <AnimatePresence initial={false}>
      {items.length > 0 && (
        <motion.div
          key="composer-queue-tray"
          initial={{ opacity: 0, y: 6, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.99 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 backdrop-blur-md shadow-xs overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--border-subtle)]/70 bg-[var(--bg-surface-2)]/40">
            <div className="flex items-center gap-1.5 text-[11px] font-medium">
              {parked ? (
                <>
                  <PauseCircle className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" />
                  <span className="text-[var(--warn)]">队列已暂停 · {items.length} 条</span>
                </>
              ) : (
                <>
                  <Layers className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span className="text-[var(--text-secondary)]">
                    待发送队列 · {items.length} 条
                    <span className="hidden sm:inline text-[var(--text-muted)] font-normal ml-1.5">
                      {busy ? '当前回复完成后自动顺序发送' : '准备发送中…'}
                    </span>
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1">
              {parked && (
                <button
                  type="button"
                  onClick={onResume}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  继续发送
                </button>
              )}
              {items.length > 1 && onClearAll && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="rounded-lg px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  清空
                </button>
              )}
            </div>
          </div>

          {/* Queued Rows */}
          <div className="divide-y divide-[var(--border-subtle)]/50 max-h-40 overflow-y-auto">
            {items.map((item, idx) => {
              const trimmed = item.text.trim();
              const isLong = trimmed.length > 90 || trimmed.includes('\n');
              const isExpanded = expandedIds.has(item.id);
              const showSteer =
                canSteer &&
                busy &&
                Boolean(onSteerNow) &&
                item.attachments.length === 0 &&
                trimmed.length > 0 &&
                !trimmed.startsWith('/');

              return (
                <div
                  key={item.id}
                  className="group flex items-start gap-2 px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]/45 transition-colors"
                >
                  <span className="mt-0.5 shrink-0 font-mono-code text-[10px] text-[var(--text-muted)] tabular-nums">
                    #{idx + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        'text-[var(--text-primary)] leading-relaxed break-words',
                        isExpanded ? 'whitespace-pre-wrap' : 'truncate',
                      )}
                    >
                      {trimmed || '（仅附件）'}
                    </div>
                    {item.attachments.length > 0 && (
                      <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                        <Paperclip className="w-2.5 h-2.5" />
                        <span>{item.attachments.length} 个附件</span>
                      </div>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-0.5 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
                    {isLong && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(item.id)}
                        title={isExpanded ? '收起预览' : '展开全文'}
                        aria-label={isExpanded ? '收起预览' : '展开全文'}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', isExpanded && 'rotate-180')} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onInterruptNow(item)}
                      title={busy ? '立即打断当前回复并发送此条' : '立即发送此条'}
                      aria-label={busy ? '立即打断并发送' : '立即发送'}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                    >
                      <Zap className="w-3 h-3" />
                      <span className="hidden sm:inline">{busy ? '打断发送' : '发送'}</span>
                    </button>

                    {showSteer && (
                      <button
                        type="button"
                        onClick={() => onSteerNow?.(item)}
                        title="纠偏插入（不打断当前进度，注入到下一步思考/工具调用）"
                        aria-label="纠偏插入"
                        className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <Compass className="w-3 h-3" />
                        <span className="hidden sm:inline">纠偏</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEdit(item)}
                      title="放回输入框编辑"
                      aria-label="编辑排队消息"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemove(item.id)}
                      title="移出队列"
                      aria-label="移除排队消息"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--err-soft)] hover:text-[var(--err)] transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
