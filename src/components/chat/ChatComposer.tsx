import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  AtSign,
  Bookmark,
  Brain,
  ChevronDown,
  Clock,
  FileText,
  FolderOpen,
  Layers,
  MessageSquareDashed,
  Paperclip,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { useModelInfo, useProfileConfig, useProfiles } from '@/hooks/useGatewayQueries';
import { useUiStore, type ApprovalMode } from '@/stores/uiStore';
import { emptyQueueList, useQueueStore, type QueuedMessage } from '@/stores/queueStore';
import { apiPut, withProfile } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { wsPool } from '@/lib/ws';
import { formatCompactNumber } from '@/lib/format';
import { PASTE_FOLD_CHARS } from '@/lib/fold';
import { REASONING_EFFORT_OPTIONS, formatReasoningLabel, getProfileDisplayName, normalizeReasoningEffort } from '@/lib/profiles';
import { AtMentionMenu, applyAtMention, extractAtQuery, type AtMatch, type AtMentionOption } from '@/components/chat/AtMentionMenu';
import { QueueTray } from '@/components/chat/QueueTray';
import { TemplatesPopover } from '@/components/chat/TemplatesPopover';
import { Select } from '@/components/ui/Select';
import { triggerNativeHaptic } from '@/lib/nativeBridge';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

const BUILTIN_SLASH = [
  { name: '/side', desc: '不打断主对话，侧边快速追问' },
  { name: '/new', desc: '开启新会话（可接标题：/new 标题）' },
  { name: '/context', desc: '查看上下文明细与 Prompt Cache 保活窗口' },
  { name: '/mcp', desc: '查看与控制 MCP 服务状态' },
  { name: '/loop', desc: '周期例行巡检（1.0.0 合并原 /heartbeat）' },
  { name: '/reload mcp', desc: '热重载 MCP 服务配置' },
  { name: '/reload skills', desc: '热重载本地与插件技能' },
  { name: '/branch', desc: '从当前节点创建分支' },
  { name: '/compress', desc: '压缩上下文历史' },
  { name: '/diff', desc: '查看工作区 Git 差异' },
  { name: '/plan', desc: '制定分步执行计划' },
  { name: '/review', desc: '启动子智能体审查代码' },
  { name: '/goal', desc: '设定长期目标并持续推进' },
  { name: '/rollback', desc: '回滚到检查点' },
  { name: '/moa', desc: '多模型协同推理' },
  { name: '/usage', desc: '查看 Token、缓存倒计时与限额' },
  { name: '/memory', desc: '查看记忆状态' },
  { name: '/skills', desc: '列出可用技能' },
];

export interface StagedAttachment {
  id: string;
  name: string;
  kind: 'image' | 'file';
  dataUrl: string;
  base64: string;
}

interface PastedTextBlock {
  id: string;
  text: string;
}

export function ChatComposer({
  sessionId,
  queueKey,
  streaming,
  stopping = false,
  contextUsedTokens,
  sideOpen = false,
  onToggleSide,
  onSideAsk,
  onSend,
  onInterruptAndSend,
  onSteer,
  onStop,
}: {
  sessionId?: string;
  queueKey?: string;
  streaming: boolean;
  stopping?: boolean;
  contextUsedTokens: number;
  sideOpen?: boolean;
  onToggleSide?: () => void;
  onSideAsk?: (question: string) => void;
  onSend: (text: string, attachments: StagedAttachment[]) => Promise<void>;
  onInterruptAndSend?: (text: string, attachments: StagedAttachment[]) => Promise<void>;
  onSteer?: (text: string) => Promise<void>;
  onStop: () => void;
}) {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setModelPickerOpen = useUiStore((s) => s.setModelPickerOpen);
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);
  const setRightPanelTab = useUiStore((s) => s.setRightPanelTab);
  const openSettings = useUiStore((s) => s.openSettings);
  const approvalMode = useUiStore((s) => s.approvalMode);
  const setApprovalMode = useUiStore((s) => s.setApprovalMode);

  const effectiveQueueKey = queueKey || (sessionId ? `chat:${sessionId}` : undefined);
  const queuedItems = useQueueStore((s) =>
    effectiveQueueKey ? (s.queues[effectiveQueueKey] as QueuedMessage<StagedAttachment>[] | undefined) : undefined,
  ) ?? emptyQueueList<StagedAttachment>();
  const queueParked = useQueueStore((s) => (effectiveQueueKey ? Boolean(s.parked[effectiveQueueKey]) : false));

  const { data: modelInfo } = useModelInfo(activeProfile);
  const { data: profileConfig } = useProfileConfig(activeProfile);
  const { data: profiles = [] } = useProfiles();
  const currentReasoning = normalizeReasoningEffort(
    (profileConfig?.agent as Record<string, unknown> | undefined)?.reasoning_effort ?? modelInfo?.reasoning_effort,
  );
  const [updatingReasoning, setUpdatingReasoning] = useState(false);

  const handleQuickReasoningChange = async (nextVal: string) => {
    setUpdatingReasoning(true);
    try {
      await apiPut(withProfile('/api/config', activeProfile), {
        config: { agent: { reasoning_effort: nextVal } },
      });
      await queryClient.invalidateQueries({ queryKey: ['config-structured', activeProfile] });
      toast.success(`思考额度已切换为：${formatReasoningLabel(nextVal, false)}`);
    } catch (err) {
      toast.error(`切换思考额度失败：${(err as Error).message}`);
    } finally {
      setUpdatingReasoning(false);
    }
  };

  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<StagedAttachment[]>([]);
  const [pastedBlocks, setPastedBlocks] = useState<PastedTextBlock[]>([]);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [slashList, setSlashList] = useState<Array<{ name: string; desc?: string }>>([]);
  const [slashIdx, setSlashIdx] = useState(0);
  const [atMatch, setAtMatch] = useState<AtMatch | null>(null);
  const [atIdx, setAtIdx] = useState(0);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const plusBtnRef = useRef<HTMLButtonElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!plusMenuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (
        plusMenuRef.current?.contains(e.target as Node) ||
        plusBtnRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setPlusMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPlusMenuOpen(false);
        plusBtnRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [plusMenuOpen]);

  const atOptions = useMemo<AtMentionOption[]>(() => {
    if (!atMatch) return [];
    const q = atMatch.query.toLowerCase();
    return profiles
      .filter((p) => p.name !== activeProfile)
      .map((p) => ({
        id: p.name,
        label: getProfileDisplayName(p),
        handle: p.handle || p.name,
        description: p.description || undefined,
        profile: p,
      }))
      .filter(
        (opt) =>
          !q ||
          opt.label.toLowerCase().includes(q) ||
          opt.handle.toLowerCase().includes(q),
      );
  }, [atMatch, profiles, activeProfile]);

  const contextLimit = modelInfo?.effective_context_length || modelInfo?.auto_context_length || 128_000;
  const ctxPct = Math.min(100, contextLimit > 0 ? Math.round((contextUsedTokens / contextLimit) * 100) : 0);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(36, el.scrollHeight))}px`;
  }, [text]);

  useEffect(() => {
    const trimmed = text.trimStart();
    if (!trimmed.startsWith('/') || trimmed.includes(' ') || trimmed.includes('\n')) {
      setSlashList([]);
      return;
    }
    const q = trimmed.toLowerCase();
    const local = BUILTIN_SLASH.filter((c) => c.name.startsWith(q));
    setSlashList(local);
    setSlashIdx(0);

    let cancelled = false;
    void wsPool
      .completeSlash(trimmed, sessionId, activeProfile)
      .then((res) => {
        if (cancelled) return;
        const remote = (res?.items ?? res?.commands ?? []).map((c) => ({
          name: c.name.startsWith('/') ? c.name : `/${c.name}`,
          desc: c.description,
        }));
        if (remote.length > 0) {
          const merged = [...remote];
          for (const l of local) {
            if (!merged.some((r) => r.name === l.name)) merged.push(l);
          }
          setSlashList(merged.slice(0, 12));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [text, sessionId, activeProfile]);

  const stageFiles = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (f.size > 25 * 1024 * 1024) {
        toast.error(`${f.name} 超过 25MB 限制`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(f);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachments((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: f.name || 'image.png',
          kind: f.type.startsWith('image/') ? 'image' : 'file',
          dataUrl,
          base64,
        },
      ]);
    }
  };

  const handlePickMention = (opt: AtMentionOption) => {
    if (!atMatch) return;
    const { nextText, nextCaret } = applyAtMention(text, atMatch, opt.handle);
    setText(nextText);
    setAtMatch(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleSubmit = async (busyAction: 'default' | 'queue' | 'interrupt' | 'steer' = 'default') => {
    const body = text.trim();
    const combinedPasted = pastedBlocks.map((b) => b.text).join('\n\n');
    const mergedText = [body, combinedPasted].filter(Boolean).join('\n\n');
    if ((!mergedText && attachments.length === 0) || sending) return;

    // Intercept `/side` or `/side <question>` even while main turn is streaming!
    if (onSideAsk && /^\/side(?:\s|$)/i.test(body)) {
      const sideQ = body.replace(/^\/side\s*/i, '').trim();
      const fullSideQ = [sideQ, combinedPasted].filter(Boolean).join('\n\n');
      setText('');
      setPastedBlocks([]);
      setSlashList([]);
      setAtMatch(null);
      onSideAsk(fullSideQ);
      return;
    }

    const snapText = text;
    const snapAtt = [...attachments];
    const snapPastes = [...pastedBlocks];

    // Mid-turn follow-up while Bot is currently streaming
    if (streaming) {
      const resolvedAction = busyAction === 'default' ? 'queue' : busyAction;

      if (resolvedAction === 'queue') {
        if (!effectiveQueueKey) return;
        useQueueStore.getState().enqueue(effectiveQueueKey, mergedText, snapAtt);
        setText('');
        setAttachments([]);
        setPastedBlocks([]);
        setSlashList([]);
        setAtMatch(null);
        toast.info('已加入待发送队列');
        return;
      }

      if (resolvedAction === 'steer' && onSteer && snapAtt.length === 0 && !mergedText.startsWith('/')) {
        setSending(true);
        setText('');
        setPastedBlocks([]);
        setSlashList([]);
        setAtMatch(null);
        try {
          await onSteer(mergedText);
        } catch (err) {
          setText(snapText);
          setPastedBlocks(snapPastes);
          toast.error(`纠偏失败：${(err as Error).message}`);
        } finally {
          setSending(false);
        }
        return;
      }

      if (resolvedAction === 'interrupt' && onInterruptAndSend) {
        setSending(true);
        setText('');
        setAttachments([]);
        setPastedBlocks([]);
        setSlashList([]);
        setAtMatch(null);
        try {
          await onInterruptAndSend(mergedText, snapAtt);
        } catch (err) {
          setText(snapText);
          setAttachments(snapAtt);
          setPastedBlocks(snapPastes);
          toast.error(`打断发送失败：${(err as Error).message}`);
        } finally {
          setSending(false);
        }
        return;
      }
      return;
    }

    setSending(true);
    setText('');
    setAttachments([]);
    setPastedBlocks([]);
    setSlashList([]);
    setAtMatch(null);
    try {
      await onSend(mergedText, snapAtt);
    } catch (err) {
      setText(snapText);
      setAttachments(snapAtt);
      setPastedBlocks(snapPastes);
      toast.error(`发送失败：${(err as Error).message}`);
    } finally {
      setSending(false);
    }
  };

  const handleEditQueued = (item: QueuedMessage<StagedAttachment>) => {
    if (!effectiveQueueKey) return;
    const taken = useQueueStore.getState().take<StagedAttachment>(effectiveQueueKey, item.id);
    if (!taken) return;
    setText((prev) => (prev.trim() ? `${taken.text}\n\n${prev}` : taken.text));
    if (taken.attachments.length > 0) {
      setAttachments((prev) => [...taken.attachments, ...prev]);
    }
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  };

  const handleInterruptQueuedNow = async (item: QueuedMessage<StagedAttachment>) => {
    if (!effectiveQueueKey || sending) return;
    const taken = useQueueStore.getState().take<StagedAttachment>(effectiveQueueKey, item.id);
    if (!taken) return;
    setSending(true);
    try {
      if (streaming && onInterruptAndSend) {
        await onInterruptAndSend(taken.text, taken.attachments);
      } else {
        await onSend(taken.text, taken.attachments);
      }
    } catch (err) {
      useQueueStore.getState().enqueue(effectiveQueueKey, taken.text, taken.attachments);
      toast.error(`立即发送失败：${(err as Error).message}`);
    } finally {
      setSending(false);
    }
  };

  const handleSteerQueuedNow = async (item: QueuedMessage<StagedAttachment>) => {
    if (!effectiveQueueKey || !onSteer || sending) return;
    const taken = useQueueStore.getState().take<StagedAttachment>(effectiveQueueKey, item.id);
    if (!taken) return;
    setSending(true);
    try {
      await onSteer(taken.text);
    } catch (err) {
      useQueueStore.getState().enqueue(effectiveQueueKey, taken.text, taken.attachments);
      toast.error(`纠偏失败：${(err as Error).message}`);
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (atMatch && atOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAtIdx((i) => (i + 1) % atOptions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAtIdx((i) => (i - 1 + atOptions.length) % atOptions.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing)) {
        e.preventDefault();
        const picked = atOptions[atIdx] ?? atOptions[0];
        if (picked) handlePickMention(picked);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAtMatch(null);
        return;
      }
    }

    if (slashList.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIdx((i) => (i + 1) % slashList.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIdx((i) => (i - 1 + slashList.length) % slashList.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        const picked = slashList[slashIdx];
        if (picked) {
          setText(`${picked.name} `);
          setSlashList([]);
        }
        return;
      }
      if (e.key === 'Escape') {
        setSlashList([]);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!streaming || (onSideAsk && /^\/side(?:\s|$)/i.test(text.trim()))) {
        void handleSubmit('default');
      } else if ((e.metaKey || e.ctrlKey) && onInterruptAndSend) {
        void handleSubmit('interrupt');
      } else if (effectiveQueueKey) {
        void handleSubmit('queue');
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.items)
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter(Boolean) as File[];
    if (files.length > 0) {
      e.preventDefault();
      void stageFiles(files);
      return;
    }
    const plain = e.clipboardData.getData('text/plain');
    if (plain && plain.length > PASTE_FOLD_CHARS) {
      e.preventDefault();
      setPastedBlocks((prev) => [
        ...prev,
        { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, text: plain },
      ]);
      toast.info(`已将 ${plain.length.toLocaleString()} 字长文本折叠为附件卡片`);
    }
  };

  const putPasteBack = (block: PastedTextBlock) => {
    setPastedBlocks((prev) => prev.filter((b) => b.id !== block.id));
    setText((prev) => (prev ? `${prev}\n${block.text}` : block.text));
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const cycleApproval = () => {
    const order: ApprovalMode[] = ['smart', 'manual', 'off'];
    const next = order[(order.indexOf(approvalMode) + 1) % order.length];
    setApprovalMode(next);
    toast.info(`审批模式：${next === 'smart' ? '智能审批' : next === 'manual' ? '手动审批' : '免审批'}`);
  };

  const ApprovalIcon = approvalMode === 'smart' ? ShieldCheck : approvalMode === 'manual' ? Shield : ShieldAlert;

  const trimmedForSlash = text.trimStart();
  const showSlashPopup =
    trimmedForSlash.startsWith('/') &&
    !trimmedForSlash.includes(' ') &&
    !trimmedForSlash.includes('\n') &&
    slashList.length > 0;

  const hasStagedItems = attachments.length > 0 || pastedBlocks.length > 0;
  const isMultiline = hasStagedItems || text.includes('\n') || text.length > 68;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) void stageFiles(e.dataTransfer.files);
      }}
      className="relative space-y-2"
    >
      {/* @ Mention Autocomplete Popup */}
      <AtMentionMenu
        open={!showSlashPopup && Boolean(atMatch) && atOptions.length > 0}
        options={atOptions}
        activeIndex={atIdx}
        onHoverIndex={setAtIdx}
        onPick={handlePickMention}
      />

      {/* Slash Command Popup (100% opaque, auto-hides immediately when text stops starting with '/') */}
      <AnimatePresence>
        {showSlashPopup && (
          <motion.div
            initial={{ opacity: 0.96, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.1 }}
            style={{ backgroundColor: 'var(--bg-surface)' }}
            className="absolute bottom-full left-0 right-0 mb-2 z-50 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)] max-h-60 overflow-y-auto"
          >
            {slashList.map((cmd, idx) => (
              <button
                key={cmd.name}
                type="button"
                onMouseEnter={() => setSlashIdx(idx)}
                onClick={() => {
                  setText(`${cmd.name} `);
                  setSlashList([]);
                  textareaRef.current?.focus();
                }}
                className={cn(
                  'w-full flex items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-left text-xs transition-colors cursor-pointer',
                  idx === slashIdx ? 'bg-[var(--bg-active)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                )}
              >
                <span className="font-mono-code font-medium text-[var(--text-primary)]">{cmd.name}</span>
                {cmd.desc && <span className="text-[11px] text-[var(--text-muted)] truncate">{cmd.desc}</span>}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clean Minimal Strip Above Input (horizontally scrollable on narrow mobile screens) */}
      <div className="flex items-center justify-between gap-2 px-0.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
        <div className="flex items-center gap-1.5 min-w-0 shrink">
          <button
            type="button"
            onClick={() => setModelPickerOpen(true)}
            title={`点击切换主模型：${modelInfo?.model || '未选择'}`}
            className="inline-flex items-center gap-1.5 h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors cursor-pointer min-w-0 shrink"
          >
            <Sparkles className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            <span className="text-[11.5px] max-w-[105px] sm:max-w-[136px] 2xl:max-w-[185px] truncate">{modelInfo?.model || '选择模型'}</span>
            <ChevronDown className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
          </button>

          <Select
            value={currentReasoning}
            disabled={updatingReasoning}
            onChange={(val) => void handleQuickReasoningChange(val)}
            size="xs"
            variant="pill"
            ariaLabel="思考额度"
            title="当前档案的默认思考额度 (agent.reasoning_effort)"
            prefix={<Brain className="w-3 h-3" />}
            selectedLabel={`思考：${formatReasoningLabel(currentReasoning, true)}`}
            className="text-[11.5px] font-medium shrink-0"
            options={REASONING_EFFORT_OPTIONS.map((opt) => ({
              value: opt.value,
              label: opt.label,
            }))}
          />
        </div>

        <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] shrink-0">
          {contextUsedTokens > 0 && (
            <span
              className="tabular-nums xl:hidden 2xl:inline mr-1"
              title={`上下文占用 ${formatCompactNumber(contextUsedTokens)} / ${formatCompactNumber(contextLimit)}`}
            >
              {formatCompactNumber(contextUsedTokens)} ({ctxPct}%)
            </span>
          )}
          <button
            type="button"
            onClick={() => setTemplatesOpen((v) => !v)}
            title="常用指令模板"
            className={cn(
              'inline-flex items-center gap-1 rounded-lg px-1.5 py-1 transition-colors cursor-pointer shrink-0',
              templatesOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                : 'hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
            )}
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">模板</span>
          </button>
          {onToggleSide && (
            <button
              type="button"
              onClick={onToggleSide}
              title="侧边追问 (/side)，不打断主对话"
              className={cn(
                'inline-flex items-center gap-1 rounded-lg px-1.5 py-1 transition-colors cursor-pointer shrink-0',
                sideOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                  : 'hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
              )}
            >
              <MessageSquareDashed className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">侧边追问</span>
            </button>
          )}
          <button
            type="button"
            onClick={cycleApproval}
            title="点击切换审批模式"
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <ApprovalIcon className={cn('w-3.5 h-3.5 shrink-0', approvalMode === 'off' && 'text-[var(--warn)]')} />
            <span className="hidden sm:inline">
              {approvalMode === 'smart' ? '智能审批' : approvalMode === 'manual' ? '手动审批' : '免审批'}
            </span>
          </button>
        </div>
      </div>

      {/* Reusable Prompt Templates Popover */}
      <TemplatesPopover
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onPick={(tplText) => {
          setText((prev) => (prev.trim() ? `${prev.trimEnd()}\n${tplText}` : tplText));
          requestAnimationFrame(() => {
            const el = textareaRef.current;
            if (el) {
              el.focus();
              el.setSelectionRange(el.value.length, el.value.length);
            }
          });
        }}
      />

      {/* Queued Messages Tray (shown above the frosted capsule when follow-ups are queued) */}
      {effectiveQueueKey && (
        <QueueTray
          items={queuedItems}
          busy={streaming}
          parked={queueParked}
          canSteer={Boolean(onSteer)}
          onInterruptNow={(item) => void handleInterruptQueuedNow(item)}
          onSteerNow={onSteer ? (item) => void handleSteerQueuedNow(item) : undefined}
          onEdit={handleEditQueued}
          onRemove={(id) => useQueueStore.getState().remove(effectiveQueueKey, id)}
          onResume={() => useQueueStore.getState().setParked(effectiveQueueKey, false)}
          onClearAll={() => useQueueStore.getState().clear(effectiveQueueKey)}
        />
      )}

      {/* Frosted Glass Input Capsule (DS-Bot [data-composer-card] aesthetic) */}
      <div
        className={cn(
          'hb-glass-composer p-2',
          isMultiline ? 'rounded-[20px]' : 'rounded-[26px]',
          dragging && 'ring-2 ring-[var(--accent)] bg-[var(--accent-soft)]',
        )}
      >
        {hasStagedItems && (
          <div className="mb-2 flex flex-wrap gap-2 px-1.5 pt-0.5">
            {pastedBlocks.map((block) => (
              <div
                key={block.id}
                title={block.text.slice(0, 260)}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs shadow-2xs"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span className="font-medium text-[var(--text-primary)] tabular-nums">
                  已粘贴文本 · {block.text.length.toLocaleString()} 字
                </span>
                <button
                  type="button"
                  onClick={() => putPasteBack(block)}
                  className="rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  放回输入框
                </button>
                <button
                  type="button"
                  onClick={() => setPastedBlocks((p) => p.filter((x) => x.id !== block.id))}
                  title="移除粘贴内容"
                  className="text-[var(--text-muted)] hover:text-[var(--err)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            {attachments.map((att) => (
              <div
                key={att.id}
                className="relative flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-7 pl-2 py-1 text-xs"
              >
                {att.kind === 'image' ? (
                  <img src={att.dataUrl} alt={att.name} className="h-7 w-7 rounded-lg object-cover" />
                ) : (
                  <Paperclip className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
                <span className="max-w-[140px] truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--err)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void stageFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <div className="relative flex shrink-0">
            <button
              ref={plusBtnRef}
              type="button"
              onClick={() => setPlusMenuOpen((v) => !v)}
              title="更多操作（上传附件、命令、工作区）"
              aria-label="展开输入工具菜单"
              aria-haspopup="menu"
              aria-expanded={plusMenuOpen}
              className={cn(
                'mb-0.5 flex h-8 w-8 items-center justify-center rounded-full transition-all cursor-pointer shrink-0 active:scale-90',
                plusMenuOpen
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-surface-2)]/70 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
              )}
            >
              <Plus className={cn('w-4 h-4 transition-transform duration-200', plusMenuOpen && 'rotate-45')} />
            </button>

            <AnimatePresence>
              {plusMenuOpen && (
                <motion.div
                  ref={plusMenuRef}
                  role="menu"
                  aria-label="输入快捷操作"
                  initial={{ opacity: 0.96, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.12 }}
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                  className="absolute bottom-full left-0 mb-2.5 z-50 w-52 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)] space-y-0.5"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <Paperclip className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span>上传图片或文件</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setRightPanelOpen(true);
                      setRightPanelTab('workspace');
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span>浏览工作区文件</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setTemplatesOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span>常用指令模板</span>
                  </button>
                  {onToggleSide && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        onToggleSide();
                      }}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <MessageSquareDashed className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        <span>侧边追问</span>
                      </span>
                      <span className="text-[10px] font-mono-code text-[var(--text-muted)]">/side</span>
                    </button>
                  )}
                  <div className="my-1 h-px bg-[var(--border-subtle)] mx-2" aria-hidden="true" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setText('/');
                      requestAnimationFrame(() => {
                        const el = textareaRef.current;
                        if (el) {
                          el.focus();
                          el.setSelectionRange(1, 1);
                        }
                      });
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Terminal className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span>快捷命令</span>
                    </span>
                    <span className="text-[10px] font-mono-code text-[var(--text-muted)]">/</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      const next = text && !/\s$/.test(text) ? `${text} @` : `${text}@`;
                      setText(next);
                      setAtMatch(extractAtQuery(next, next.length));
                      setAtIdx(0);
                      requestAnimationFrame(() => {
                        const el = textareaRef.current;
                        if (el) {
                          el.focus();
                          el.setSelectionRange(next.length, next.length);
                        }
                      });
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <AtSign className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span>提及智能体</span>
                    </span>
                    <span className="text-[10px] font-mono-code text-[var(--text-muted)]">@</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      openSettings('overview');
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span>工作台总览与定时任务</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => {
              const v = e.target.value;
              setText(v);
              const caret = e.target.selectionStart ?? v.length;
              const match = extractAtQuery(v, caret);
              setAtMatch(match);
              setAtIdx(0);
            }}
            onClick={(e) => {
              const el = e.currentTarget;
              setAtMatch(extractAtQuery(el.value, el.selectionStart ?? el.value.length));
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={
              streaming
                ? '回复进行中：输入可排队或打断…'
                : '发消息，输入 / 命令或 @ 提及…'
            }
            className="block flex-1 resize-none bg-transparent py-2 text-sm leading-5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none max-h-[180px] [&::-webkit-scrollbar]:hidden [scrollbar-width:none]"
          />

          {streaming ? (
            <div className="mb-0.5 flex items-center gap-1.5 shrink-0">
              {(text.trim() || hasStagedItems) && (
                <>
                  {effectiveQueueKey && (
                    <button
                      key="queue-btn"
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSubmit('queue')}
                      title="加入待发送队列，当前回复完成后自动执行 (Enter)"
                      className="hb-pop-in inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95 disabled:opacity-40 transition-all cursor-pointer shrink-0"
                    >
                      <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>排队</span>
                    </button>
                  )}
                  {onInterruptAndSend && (
                    <button
                      key="interrupt-send-btn"
                      type="button"
                      disabled={sending || stopping}
                      onClick={() => void handleSubmit('interrupt')}
                      title="立即打断当前回复并发送此消息 (⌘/Ctrl + Enter)"
                      className="hb-pop-in inline-flex h-8 items-center gap-1 rounded-full bg-ink-btn px-2.5 text-xs font-medium hover:opacity-90 active:scale-95 disabled:opacity-40 transition-all cursor-pointer shrink-0 shadow-xs"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>打断</span>
                    </button>
                  )}
                </>
              )}
              <button
                key="stop-btn"
                type="button"
                disabled={stopping}
                onClick={() => {
                  triggerNativeHaptic('warning');
                  onStop();
                }}
                title="终止当前对话"
                aria-label="终止当前对话"
                className={cn(
                  'hb-pop-in inline-flex h-8 w-8 items-center justify-center rounded-full active:scale-90 disabled:opacity-50 transition-all cursor-pointer shrink-0 shadow-xs',
                  text.trim() || hasStagedItems
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--err)] hover:bg-[var(--err)] hover:text-white'
                    : 'bg-ink-btn hover:bg-[var(--err)] hover:text-white',
                )}
              >
                <Square className="w-3 h-3 fill-current rounded-[2px]" />
              </button>
            </div>
          ) : (
            <button
              key="send-btn"
              type="button"
              disabled={sending || (!text.trim() && !hasStagedItems)}
              onClick={() => {
                triggerNativeHaptic('light');
                void handleSubmit('default');
              }}
              title="发送"
              className="hb-pop-in mb-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink-btn hover:opacity-90 active:scale-90 disabled:opacity-25 disabled:pointer-events-none transition-all cursor-pointer shrink-0"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
