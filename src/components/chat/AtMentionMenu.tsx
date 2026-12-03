import { AnimatePresence, motion } from 'motion/react';
import { BotAvatar, RoomAvatar } from '@/components/ui/BotAvatar';
import type { ProfileItem } from '@/types/gateway';
import { cn } from '@/lib/cn';

export interface AtMentionOption {
  id: string;
  label: string;
  handle: string;
  description?: string;
  profile?: ProfileItem;
  isEveryone?: boolean;
  everyoneMembers?: string[];
}

export interface AtMatch {
  start: number;
  end: number;
  query: string;
}

/**
 * Extracts an active `@query` immediately preceding the caret when `@` starts a line
 * or follows whitespace (ignoring email addresses such as `foo@bar.com`).
 */
export function extractAtQuery(text: string, caret: number): AtMatch | null {
  const pos = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, pos);
  const match = /(?:^|[\s\n])@([^\s@\n]{0,28})$/.exec(before);
  if (!match) return null;
  const query = match[1];
  const atIndex = pos - query.length - 1;
  return { start: atIndex, end: pos, query };
}

export function applyAtMention(text: string, match: AtMatch, handle: string): { nextText: string; nextCaret: number } {
  const clean = handle.replace(/^@+/, '');
  const insertion = `@${clean} `;
  const nextText = `${text.slice(0, match.start)}${insertion}${text.slice(match.end)}`;
  return { nextText, nextCaret: match.start + insertion.length };
}

export function AtMentionMenu({
  open,
  options,
  activeIndex,
  onHoverIndex,
  onPick,
}: {
  open: boolean;
  options: AtMentionOption[];
  activeIndex: number;
  onHoverIndex: (idx: number) => void;
  onPick: (opt: AtMentionOption) => void;
}) {
  return (
    <AnimatePresence>
      {open && options.length > 0 && (
        <motion.div
          initial={{ opacity: 0.96, y: 6, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.985 }}
          transition={{ duration: 0.1 }}
          style={{ backgroundColor: 'var(--bg-surface)' }}
          role="listbox"
          aria-label="提及成员"
          className="absolute bottom-full left-0 right-0 mb-2 z-50 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)] max-h-64 overflow-y-auto"
        >
          <div className="px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-muted)]">
            提及智能体 · ↑↓ 选择 · Enter 确认
          </div>
          {options.map((opt, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => onHoverIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onPick(opt);
                }}
                className={cn(
                  'w-full flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {opt.isEveryone ? (
                    <RoomAvatar members={opt.everyoneMembers ?? []} fallbackName="everyone" size={24} />
                  ) : (
                    <BotAvatar name={opt.profile?.name || opt.handle} profile={opt.profile} size={24} live />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-[var(--text-primary)]">{opt.label}</span>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">@{opt.handle}</span>
                    </div>
                    {opt.description && (
                      <div className="truncate text-[10.5px] text-[var(--text-muted)]">{opt.description}</div>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
