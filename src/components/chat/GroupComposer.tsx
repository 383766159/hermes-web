import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  AtSign,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Paperclip,
  Plus,
  Square,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useUiStore } from '@/stores/uiStore';
import { emptyQueueList, useQueueStore, type QueuedMessage } from '@/stores/queueStore';
import { PASTE_FOLD_CHARS } from '@/lib/fold';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { AtMentionMenu, applyAtMention, extractAtQuery, type AtMatch, type AtMentionOption } from '@/components/chat/AtMentionMenu';
import { QueueTray } from '@/components/chat/QueueTray';
import type { GroupMemberInfo } from '@/components/chat/GroupInspector';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

const MAX_GROUP_FILE_BYTES = 15_000_000; // Gateway MAX_ATTACHMENT_BYTES = 15 MB
const MAX_GROUP_FILES_PER_MSG = 8; // Gateway MAX_ATTACHMENTS_PER_MESSAGE = 8

export interface GroupStagedAttachment {
  id: string;
  name: string;
  kind: 'image' | 'pdf' | 'file';
  mime: string;
  size: number;
  dataUrl: string;
  base64: string;
}

interface PastedTextBlock {
  id: string;
  text: string;
}

function sanitizeFileName(raw: string, fallbackExt: string): string {
  const base = raw
    .split(/[\\/]/)
    .pop()
    ?.replace(/[\x00\r\n]/g, '')
    .trim();
  if (!base || base === '.' || base === '..') {
    return `attachment-${Date.now().toString(36)}.${fallbackExt}`;
  }
  return base.slice(0, 240);
}

/** Sniff magic bytes so declared `kind` & `mime` always match Hermes gateway validation. */
function sniffMimeAndKind(bytes: Uint8Array, declaredMime: string, fileName: string): {
  kind: 'image' | 'pdf' | 'file';
  mime: string;
  ext: string;
} {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { kind: 'image', mime: 'image/png', ext: 'png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { kind: 'image', mime: 'image/gif', ext: 'gif' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { kind: 'image', mime: 'image/webp', ext: 'webp' };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { kind: 'image', mime: 'image/bmp', ext: 'bmp' };
  }
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { kind: 'pdf', mime: 'application/pdf', ext: 'pdf' };
  }

  const lowerMime = (declaredMime || '').trim().toLowerCase();
  const extFromName = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() || 'bin' : 'bin';

  // Gateway refuses generic `file` with image/* or application/pdf mime
  if (lowerMime.startsWith('image/') || lowerMime === 'application/pdf') {
    return { kind: 'file', mime: 'application/octet-stream', ext: extFromName };
  }
  // Check UTF-8 text validity if declared text/*
  if (lowerMime.startsWith('text/')) {
    let hasNull = false;
    for (let i = 0; i < Math.min(bytes.length, 4096); i++) {
      if (bytes[i] === 0) {
        hasNull = true;
        break;
      }
    }
    if (!hasNull) {
      return { kind: 'file', mime: lowerMime, ext: extFromName };
    }
    return { kind: 'file', mime: 'application/octet-stream', ext: extFromName };
  }

  const validMime = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(lowerMime);
  return {
    kind: 'file',
    mime: validMime ? lowerMime : 'application/octet-stream',
    ext: extFromName,
  };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function GroupComposer({
  queueKey,
  members,
  memberAvatarKeys,
  isRunning,
  sending,
  pendingMention,
  onConsumePendingMention,
  onSend,
  onInterruptAndSend,
  onStop,
}: {
  queueKey?: string;
  members: GroupMemberInfo[];
  memberAvatarKeys: string[];
  isRunning: boolean;
  sending: boolean;
  pendingMention?: { id: number; handle: string } | null;
  onConsumePendingMention?: () => void;
  onSend: (text: string, attachments: GroupStagedAttachment[]) => Promise<void>;
  onInterruptAndSend?: (text: string, attachments: GroupStagedAttachment[]) => Promise<void>;
  onStop: () => void;
}) {
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);
  const setRightPanelTab = useUiStore((s) => s.setRightPanelTab);

  const queuedItems = useQueueStore((s) =>
    queueKey ? (s.queues[queueKey] as QueuedMessage<GroupStagedAttachment>[] | undefined) : undefined,
  ) ?? emptyQueueList<GroupStagedAttachment>();
  const queueParked = useQueueStore((s) => (queueKey ? Boolean(s.parked[queueKey]) : false));

  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<GroupStagedAttachment[]>([]);
  const [pastedBlocks, setPastedBlocks] = useState<PastedTextBlock[]>([]);
  const [dragging, setDragging] = useState(false);
  const [atMatch, setAtMatch] = useState<AtMatch | null>(null);
  const [atIdx, setAtIdx] = useState(0);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const plusBtnRef = useRef<HTMLButtonElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);

  // Consume external `@handle` click from GroupInspector member list
  useEffect(() => {
    if (!pendingMention) return;
    const clean = pendingMention.handle.replace(/^@+/, '');
    setText((prev) => {
      const prefix = prev.trim().length > 0 ? `${prev.trimEnd()} ` : '';
      return `${prefix}@${clean} `;
    });
    onConsumePendingMention?.();
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }, [pendingMention, onConsumePendingMention]);

  // Close `+` menu on outside click / Escape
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

  // Auto-grow textarea height (matches ChatComposer 36px..180px, dead-centered on single line)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(36, el.scrollHeight))}px`;
  }, [text]);

  const atOptions = useMemo<AtMentionOption[]>(() => {
    if (!atMatch) return [];
    const q = atMatch.query.toLowerCase();
    const list: AtMentionOption[] = members
      .map((m) => ({
        id: m.key,
        label: m.label,
        handle: m.handle || m.key,
        description: m.role || m.profile?.description || undefined,
        profile: m.profile,
      }))
      .filter(
        (opt) =>
          !q ||
          opt.label.toLowerCase().includes(q) ||
          opt.handle.toLowerCase().includes(q),
      );
    if (
      members.length > 1 &&
      (!q || ['everyone', 'all', '所有人', '全体'].some((w) => w.startsWith(q)))
    ) {
      list.push({
        id: '__everyone__',
        label: '所有人',
        handle: 'everyone',
        description: `通知群内全部 ${members.length} 位智能体`,
        isEveryone: true,
        everyoneMembers: memberAvatarKeys,
      });
    }
    return list;
  }, [atMatch, members, memberAvatarKeys]);

  const insertMentionToken = (handle: string) => {
    const clean = handle.replace(/^@+/, '');
    setText((prev) => {
      const prefix = prev.trim().length > 0 ? `${prev.trimEnd()} ` : '';
      return `${prefix}@${clean} `;
    });
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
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

  const stageFiles = async (rawFiles: FileList | File[]) => {
    const incoming = Array.from(rawFiles);
    let remaining = MAX_GROUP_FILES_PER_MSG - attachments.length;
    if (remaining <= 0) {
      toast.error(`单条群聊消息最多附加 ${MAX_GROUP_FILES_PER_MSG} 个文件`);
      return;
    }

    const nextStaged: GroupStagedAttachment[] = [];
    for (const f of incoming) {
      if (remaining <= 0) {
        toast.info(`已达单条消息 ${MAX_GROUP_FILES_PER_MSG} 个附件上限`);
        break;
      }
      if (f.size === 0) {
        toast.error(`${f.name || '文件'} 为空，无法上传`);
        continue;
      }
      if (f.size > MAX_GROUP_FILE_BYTES) {
        toast.error(`${f.name || '文件'} 超过 15MB 限制`);
        continue;
      }
      const buf = await f.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const { kind, mime, ext } = sniffMimeAndKind(bytes, f.type, f.name);
      const base64 = arrayBufferToBase64(buf);
      const dataUrl = `data:${mime};base64,${base64}`;
      const rawName = f.name && f.name.trim() ? f.name : `pasted-${Date.now().toString(36)}.${ext}`;
      const name = sanitizeFileName(rawName, ext);
      nextStaged.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name,
        kind,
        mime,
        size: bytes.byteLength,
        dataUrl,
        base64,
      });
      remaining -= 1;
    }
    if (nextStaged.length > 0) {
      setAttachments((prev) => [...prev, ...nextStaged]);
    }
  };

  const handleSubmit = async (busyAction: 'default' | 'queue' | 'interrupt' = 'default') => {
    const body = text.trim();
    const combinedPasted = pastedBlocks.map((b) => b.text).join('\n\n');
    const mergedText = [body, combinedPasted].filter(Boolean).join('\n\n');
    if ((!mergedText && attachments.length === 0) || sending) return;

    const snapText = text;
    const snapAtt = [...attachments];
    const snapPastes = [...pastedBlocks];

    if (isRunning) {
      const resolvedAction = busyAction === 'default' ? 'queue' : busyAction;
      if (resolvedAction === 'queue' && queueKey) {
        useQueueStore.getState().enqueue(queueKey, mergedText, snapAtt);
        setText('');
        setAttachments([]);
        setPastedBlocks([]);
        setAtMatch(null);
        toast.info('已加入群聊待发送队列');
        return;
      }
      if (resolvedAction === 'interrupt' && onInterruptAndSend) {
        setText('');
        setAttachments([]);
        setPastedBlocks([]);
        setAtMatch(null);
        try {
          await onInterruptAndSend(mergedText, snapAtt);
        } catch (err) {
          setText(snapText);
          setAttachments(snapAtt);
          setPastedBlocks(snapPastes);
          toast.error(`打断发送失败：${(err as Error).message}`);
        }
        return;
      }
    }

    setText('');
    setAttachments([]);
    setPastedBlocks([]);
    setAtMatch(null);
    try {
      await onSend(mergedText, snapAtt);
    } catch (err) {
      setText(snapText);
      setAttachments(snapAtt);
      setPastedBlocks(snapPastes);
      toast.error(`发送失败：${(err as Error).message}`);
    }
  };

  const handleEditQueued = (item: QueuedMessage<GroupStagedAttachment>) => {
    if (!queueKey) return;
    const taken = useQueueStore.getState().take<GroupStagedAttachment>(queueKey, item.id);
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

  const handleInterruptQueuedNow = async (item: QueuedMessage<GroupStagedAttachment>) => {
    if (!queueKey || sending) return;
    const taken = useQueueStore.getState().take<GroupStagedAttachment>(queueKey, item.id);
    if (!taken) return;
    try {
      if (isRunning && onInterruptAndSend) {
        await onInterruptAndSend(taken.text, taken.attachments);
      } else {
        await onSend(taken.text, taken.attachments);
      }
    } catch (err) {
      useQueueStore.getState().enqueue(queueKey, taken.text, taken.attachments);
      toast.error(`立即发送失败：${(err as Error).message}`);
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

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!isRunning) {
        void handleSubmit('default');
      } else if ((e.metaKey || e.ctrlKey) && onInterruptAndSend) {
        void handleSubmit('interrupt');
      } else if (queueKey) {
        void handleSubmit('queue');
      } else {
        void handleSubmit('default');
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const itemFiles = Array.from(e.clipboardData.items || [])
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter(Boolean) as File[];
    const files = itemFiles.length > 0 ? itemFiles : Array.from(e.clipboardData.files || []);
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
        open={Boolean(atMatch) && atOptions.length > 0}
        options={atOptions}
        activeIndex={atIdx}
        onHoverIndex={setAtIdx}
        onPick={handlePickMention}
      />

      {/* Clean Minimal Strip Above Input (matches ChatComposer pill row) */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
          {members.length > 1 && (
            <button
              type="button"
              onClick={() => insertMentionToken('everyone')}
              title="点击插入 @everyone 通知全部成员"
              className="inline-flex items-center gap-1.5 h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
            >
              <Users className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
              <span>@everyone</span>
            </button>
          )}
          {members.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => insertMentionToken(m.handle || m.key)}
              title={`点击提及 ${m.label} (@${m.handle || m.key})`}
              className="inline-flex items-center gap-1.5 h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-1.5 pr-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
            >
              <BotAvatar name={m.key} profile={m.profile} size={16} />
              <span className="max-w-[90px] truncate">{m.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] shrink-0">
          {attachments.length > 0 && (
            <span className="tabular-nums">{attachments.length}/{MAX_GROUP_FILES_PER_MSG} 附件</span>
          )}
          <button
            type="button"
            onClick={() => {
              setRightPanelOpen(true);
              setRightPanelTab('workspace');
            }}
            title="打开群聊工作区"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">工作区</span>
          </button>
        </div>
      </div>

      {/* Queued Messages Tray */}
      {queueKey && (
        <QueueTray
          items={queuedItems}
          busy={isRunning}
          parked={queueParked}
          canSteer={false}
          onInterruptNow={(item) => void handleInterruptQueuedNow(item)}
          onEdit={handleEditQueued}
          onRemove={(id) => useQueueStore.getState().remove(queueKey, id)}
          onResume={() => useQueueStore.getState().setParked(queueKey, false)}
          onClearAll={() => useQueueStore.getState().clear(queueKey)}
        />
      )}

      {/* Frosted Glass Input Capsule (1:1 unified with ChatComposer!) */}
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
                  title="移除附件"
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
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void stageFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Expandable `+` Popover Menu (matches ChatComposer 1:1) */}
          <div className="relative flex shrink-0">
            <button
              ref={plusBtnRef}
              type="button"
              onClick={() => setPlusMenuOpen((v) => !v)}
              title="更多操作（上传图片/文件、@ 提及、工作区）"
              aria-label="展开群聊输入工具菜单"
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
                  aria-label="群聊输入快捷操作"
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
                      imageInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span>上传图片（支持直接粘贴）</span>
                  </button>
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
                    <span>上传 PDF 或文件</span>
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
                    <span>浏览群聊工作区</span>
                  </button>
                  <div className="my-1 h-px bg-[var(--border-subtle)] mx-2" aria-hidden="true" />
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
                      <span>提及群内智能体</span>
                    </span>
                    <span className="text-[10px] font-mono-code text-[var(--text-muted)]">@</span>
                  </button>
                  {members.length > 1 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        insertMentionToken('everyone');
                      }}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Users className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        <span>通知全部成员</span>
                      </span>
                      <span className="text-[10px] font-mono-code text-[var(--text-muted)]">@all</span>
                    </button>
                  )}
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
              setAtMatch(extractAtQuery(v, caret));
              setAtIdx(0);
            }}
            onClick={(e) => {
              const el = e.currentTarget;
              setAtMatch(extractAtQuery(el.value, el.selectionStart ?? el.value.length));
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={
              isRunning
                ? '讨论进行中：输入可排队或打断…'
                : '在群聊中发言，输入 @ 提及成员…'
            }
            className="block flex-1 resize-none bg-transparent py-2 text-sm leading-5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none max-h-[180px] [&::-webkit-scrollbar]:hidden [scrollbar-width:none]"
          />

          {isRunning ? (
            <div className="mb-0.5 flex items-center gap-1.5 shrink-0">
              {(text.trim() || hasStagedItems) && (
                <>
                  {queueKey && (
                    <button
                      key="group-queue-btn"
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSubmit('queue')}
                      title="加入群聊待发送队列，当前轮次完成后自动发送 (Enter)"
                      className="hb-pop-in inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95 disabled:opacity-40 transition-all cursor-pointer shrink-0"
                    >
                      <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>排队</span>
                    </button>
                  )}
                  {onInterruptAndSend && (
                    <button
                      key="group-interrupt-btn"
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSubmit('interrupt')}
                      title="立即停止当前讨论并发送此消息 (⌘/Ctrl + Enter)"
                      className="hb-pop-in inline-flex h-8 items-center gap-1 rounded-full bg-ink-btn px-2.5 text-xs font-medium hover:opacity-90 active:scale-95 disabled:opacity-40 transition-all cursor-pointer shrink-0 shadow-xs"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>打断</span>
                    </button>
                  )}
                </>
              )}
              <button
                key="group-stop-btn"
                type="button"
                onClick={onStop}
                title="停止当前多智能体讨论轮次"
                aria-label="停止当前讨论"
                className={cn(
                  'hb-pop-in inline-flex h-8 w-8 items-center justify-center rounded-full active:scale-90 transition-all cursor-pointer shrink-0 shadow-xs',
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
              key="group-send-btn"
              type="button"
              disabled={sending || (!text.trim() && !hasStagedItems)}
              onClick={() => void handleSubmit('default')}
              title="发送"
              aria-label="发送群聊消息"
              className="hb-pop-in mb-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink-btn hover:opacity-90 active:scale-90 disabled:opacity-25 disabled:pointer-events-none transition-all cursor-pointer shrink-0"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
