/**
 * Smart message & paste folding helpers (inspired by DS-Bot's `fold.js` and `paste-card.js`).
 * Automatically closes unclosed Markdown code fences when truncating a preview so folded text
 * never corrupts downstream Markdown rendering.
 */

export const PASTE_FOLD_CHARS = 1500;
export const USER_FOLD_LIMIT = { chars: 1500, lines: 24 } as const;
export const ASSISTANT_HUGE_FOLD_LIMIT = { chars: 20_000, lines: Infinity } as const;

const PREVIEW_LINES = 10;
const PREVIEW_CHARS = 620;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;

function closesFence(line: string, openMarker: string): boolean {
  const m = FENCE_CLOSE.exec(line)?.[1];
  return m !== undefined && m[0] === openMarker[0] && m.length >= openMarker.length;
}

function cutSafeSurrogate(text: string, end: number): string {
  if (end >= text.length) return text;
  const code = text.charCodeAt(end - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? end - 1 : end);
}

function countLines(text: string): number {
  let lines = 1;
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
    lines += 1;
  }
  return lines;
}

function findUnclosedFence(lines: string[]): string | null {
  let open: string | null = null;
  for (const line of lines) {
    const marker = FENCE_OPEN.exec(line)?.[1];
    if (!marker) continue;
    if (open === null) open = marker;
    else if (closesFence(line, open)) open = null;
  }
  return open;
}

export interface FoldPreview {
  preview: string;
  totalLines: number;
  totalChars: number;
}

export function computeFoldPreview(
  text: string,
  limit: { chars: number; lines: number } = USER_FOLD_LIMIT,
  markdown = false,
): FoldPreview | null {
  if (!text) return null;
  const totalLines = countLines(text);
  const totalChars = text.length;
  if (totalChars <= limit.chars && totalLines <= limit.lines) return null;

  const body = text.replace(/^(\s*\n)+/, '');
  if (!body.trim()) return null;

  let head = body.split('\n').slice(0, PREVIEW_LINES).join('\n');
  if (head.length > PREVIEW_CHARS) {
    const nl = head.lastIndexOf('\n', PREVIEW_CHARS);
    head = cutSafeSurrogate(head, nl > 0 ? nl : PREVIEW_CHARS);
  }
  if (!head.trim()) head = cutSafeSurrogate(body, PREVIEW_CHARS);

  if (markdown) {
    const unclosed = findUnclosedFence(head.split('\n'));
    if (unclosed) {
      head = `${head}\n${unclosed}`;
    }
  }

  return { preview: head, totalLines, totalChars };
}
