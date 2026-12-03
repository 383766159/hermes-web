import { AnimatePresence, motion } from 'motion/react';
import { ShieldAlert, Terminal } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

export function ApprovalBanner({ sessionId }: { sessionId?: string }) {
  const approvals = useChatStore((s) => s.approvals);
  const resolveApproval = useChatStore((s) => s.resolveApproval);
  const activeProfile = useUiStore((s) => s.activeProfile);

  const visible = sessionId
    ? approvals.filter((a) => !a.session_id || a.session_id === sessionId)
    : approvals;

  return (
    <AnimatePresence>
      {visible.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 400, damping: 32 }}
          className="space-y-2 mb-3"
        >
          {visible.map((req) => (
            <div
              key={req.request_id}
              className="glass-card rounded-2xl border-[var(--warn)]/45 bg-[var(--warn-soft)]/35 p-4 shadow-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--warn-soft)] text-[var(--warn)] shrink-0">
                    <ShieldAlert className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        需要审批：{req.tool_name || req.kind || '执行操作'}
                      </span>
                      {req.risk && <Badge tone="warn">{req.risk}</Badge>}
                    </div>
                    {req.description && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">{req.description}</p>
                    )}
                    {req.command && (
                      <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-[var(--code-bg)] border border-[var(--border-subtle)] px-3 py-2 text-xs font-mono-code text-[var(--text-primary)] overflow-x-auto">
                        <Terminal className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        <code>{req.command}</code>
                      </div>
                    )}
                    {!req.command && req.args && Object.keys(req.args).length > 0 && (
                      <pre className="mt-2 max-h-28 overflow-auto rounded-xl bg-[var(--code-bg)] border border-[var(--border-subtle)] p-2.5 text-[11px] font-mono-code text-[var(--text-secondary)]">
                        {JSON.stringify(req.args, null, 2)}
                      </pre>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
                <Button variant="danger" size="sm" onClick={() => void resolveApproval(req.request_id, 'deny', activeProfile)}>
                  拒绝
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void resolveApproval(req.request_id, 'session', activeProfile)}>
                  本会话允许
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void resolveApproval(req.request_id, 'always', activeProfile)}>
                  始终允许
                </Button>
                <Button variant="primary" size="sm" onClick={() => void resolveApproval(req.request_id, 'once', activeProfile)}>
                  允许一次
                </Button>
              </div>
            </div>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
