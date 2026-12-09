import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellOff,
  Check,
  Copy,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { HermesLogo } from '@/components/ui/HermesLogo';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

interface GatewayStatusPopoverProps {
  open: boolean;
  onClose: () => void;
  anchorClassName?: string;
  baseUrl?: string;
  username?: string;
  version?: string;
  wsState: string;
  modelName?: string;
  platformsConnected: number;
  platformsConfigured: number;
  desktopNotifications: boolean;
  persistentAuth?: boolean;
  onToggleNotifications: () => void;
  onReconnect: () => void;
  onOpenSystem: () => void;
}

export function GatewayStatusPopover({
  open,
  onClose,
  anchorClassName,
  baseUrl,
  username,
  version,
  wsState,
  modelName,
  platformsConnected,
  platformsConfigured,
  desktopNotifications,
  persistentAuth = false,
  onToggleNotifications,
  onReconnect,
  onOpenSystem,
}: GatewayStatusPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose]);

  const handleCopyUrl = async () => {
    if (!baseUrl) return;
    try {
      await navigator.clipboard.writeText(baseUrl);
      setCopiedUrl(true);
      toast.success('已复制网关地址');
      window.setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      toast.error('复制失败');
    }
  };

  const wsTone = wsState === 'open' ? 'ok' : wsState === 'connecting' ? 'warn' : 'err';
  const wsLabel = wsState === 'open' ? '实时在线' : wsState === 'connecting' ? '连接中…' : '已断开';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="dialog"
          aria-label="网关与连接状态"
          initial={{ opacity: 0, y: 6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.97 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={{ backgroundColor: 'var(--bg-surface)' }}
          className={cn(
            'z-50 w-72 rounded-2xl border border-[var(--border-strong)] p-3 shadow-[var(--shadow-float)] space-y-3',
            anchorClassName,
          )}
        >
          {/* Brand & Live Status Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <HermesLogo size={28} className="rounded-[8px]" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">Hermes 网关</span>
                  <span className="rounded-md bg-[var(--bg-surface-2)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)] tabular-nums">
                    v{version || '0.23.4'}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  {username || 'admin'}
                </div>
              </div>
            </div>
            <Badge tone={wsTone} dot>
              {wsLabel}
            </Badge>
          </div>

          {/* Server URL Pill */}
          {baseUrl && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5">
              <span className="truncate font-mono-code text-[11px] text-[var(--text-secondary)]">
                {baseUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                title="复制网关地址"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5 text-[var(--ok)]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          {/* Persistent Android Auto-Renew Pill */}
          {persistentAuth && (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--ok)]/25 bg-[var(--ok-soft)] px-2.5 py-1.5 text-[11px] text-[var(--ok)]">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="font-medium">持久在线 · Keystore 自动无感续期</span>
            </div>
          )}

          {/* Compact 2-column Metrics */}
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <div className="rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-2 min-w-0">
              <div className="text-[10px] text-[var(--text-muted)]">当前模型</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)] truncate" title={modelName || '—'}>
                {modelName || '—'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-2 min-w-0">
              <div className="text-[10px] text-[var(--text-muted)]">消息平台</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
                {platformsConnected} / {platformsConfigured} 已连接
              </div>
            </div>
          </div>

          {/* Quick Toggles & Actions */}
          <div className="space-y-1 pt-0.5 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onToggleNotifications}
              className="w-full flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                {desktopNotifications ? (
                  <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
                ) : (
                  <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
                <span>后台任务完成桌面提醒</span>
              </span>
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                  desktopNotifications
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'bg-[var(--bg-surface-2)] text-[var(--text-muted)]',
                )}
              >
                {desktopNotifications ? '已开' : '关闭'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  onReconnect();
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重连网关</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenSystem();
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>系统体检</span>
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
