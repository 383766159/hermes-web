import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bookmark, Plus, Search, Trash2, X } from 'lucide-react';
import { useTemplatesStore, type PromptTemplate } from '@/stores/templatesStore';
import { toast } from 'sonner';

interface TemplatesPopoverProps {
  open: boolean;
  onClose: () => void;
  onPick: (content: string) => void;
}

export function TemplatesPopover({ open, onClose, onPick }: TemplatesPopoverProps) {
  const templates = useTemplatesStore((s) => s.templates);
  const addTemplate = useTemplatesStore((s) => s.addTemplate);
  const removeTemplate = useTemplatesStore((s) => s.removeTemplate);

  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTag, setNewTag] = useState('');
  const [newContent, setNewContent] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setCreating(false);
      setQuery('');
      return undefined;
    }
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.content.toLowerCase().includes(q) ||
        (t.tag ?? '').toLowerCase().includes(q),
    );
  }, [templates, query]);

  const handleSave = () => {
    if (!newTitle.trim() || !newContent.trim()) {
      toast.error('请填写模板名称和指令内容');
      return;
    }
    addTemplate({ title: newTitle, content: newContent, tag: newTag });
    setNewTitle('');
    setNewTag('');
    setNewContent('');
    setCreating(false);
    toast.success('已保存常用指令模板');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="dialog"
          aria-label="常用指令模板"
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
          transition={{ duration: 0.14 }}
          style={{ backgroundColor: 'var(--bg-surface)' }}
          className="absolute bottom-full left-0 mb-2.5 z-50 w-80 sm:w-96 max-w-[calc(100vw-32px)] rounded-2xl border border-[var(--border-strong)] shadow-[var(--shadow-float)] overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Bookmark className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>常用指令模板</span>
              <span className="text-[10.5px] font-normal text-[var(--text-muted)] tabular-nums">
                ({templates.length})
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCreating((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{creating ? '返回列表' : '新建'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {creating ? (
            <div className="p-3 space-y-2.5 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="模板名称（如：每日广告诊断）"
                  autoFocus
                  className="col-span-2 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />
                <input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="标签（可选）"
                  className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <textarea
                rows={4}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="输入可复用的完整提示词或运维指令…"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-lg px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="rounded-lg bg-ink-btn px-3 py-1 text-xs font-medium hover:opacity-90 cursor-pointer"
                >
                  保存模板
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="px-2.5 pt-2 pb-1">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索模板名称或关键词…"
                    className="w-full h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
                  />
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                {filtered.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                    暂无匹配的模板，点击右上角「新建」添加
                  </div>
                ) : (
                  filtered.map((tpl: PromptTemplate) => (
                    <div
                      key={tpl.id}
                      className="group flex items-start gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onPick(tpl.content);
                          onClose();
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {tpl.title}
                          </span>
                          {tpl.tag && (
                            <span className="shrink-0 rounded-md bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                              {tpl.tag}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)] line-clamp-2 leading-snug">
                          {tpl.content}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeTemplate(tpl.id);
                          toast.info(`已删除模板「${tpl.title}」`);
                        }}
                        title="删除模板"
                        aria-label={`删除模板 ${tpl.title}`}
                        className="opacity-0 group-hover:opacity-100 mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--err-soft)] hover:text-[var(--err)] transition-all cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
