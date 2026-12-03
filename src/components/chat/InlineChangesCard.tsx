import { useMemo, useState } from 'react';
import { ChevronDown, ExternalLink, FileDiff } from 'lucide-react';
import type { ToolCallTrace } from '@/types/gateway';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

const FILE_EDIT_TOOLS = new Set([
  'write_file',
  'patch',
  'edit_file',
  'replace_file_content',
  'multi_replace_file_content',
  'apply_patch',
  'str_replace_editor',
  'create_file',
  'delete_file',
  'file_write',
  'file_edit',
]);

export interface TurnFileChange {
  path: string;
  basename: string;
  added: number;
  deleted: number;
  diffLines: string[];
}

function parseArgsObject(args: unknown): Record<string, any> | null {
  if (!args) return null;
  if (typeof args === 'object' && !Array.isArray(args)) return args as Record<string, any>;
  if (typeof args === 'string') {
    const trimmed = args.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        return parsed && typeof parsed === 'object' ? parsed : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function lineCount(str: unknown): number {
  if (typeof str !== 'string' || !str) return 0;
  return str.split('\n').length;
}

function extractDiffLinesFromPatch(patchText: string): { added: number; deleted: number; lines: string[] } {
  const raw = patchText.split('\n');
  let added = 0;
  let deleted = 0;
  const lines: string[] = [];
  for (const line of raw) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) {
      added += 1;
      lines.push(line);
    } else if (line.startsWith('-')) {
      deleted += 1;
      lines.push(line);
    } else if (line.startsWith('@@') || line.startsWith(' ')) {
      lines.push(line);
    }
  }
  return { added, deleted, lines: lines.slice(0, 80) };
}

/**
 * Extracts file modifications performed during a single assistant turn's tool calls.
 * Produces compact +added / -deleted stats and inline diff previews with zero extra network calls.
 */
export function extractTurnFileChanges(tools: ToolCallTrace[]): TurnFileChange[] {
  const byPath = new Map<string, TurnFileChange>();

  for (const t of tools) {
    const toolName = (t.name || '').toLowerCase();
    const isFileTool =
      FILE_EDIT_TOOLS.has(toolName) ||
      toolName.endsWith('_write_file') ||
      toolName.endsWith('_edit_file') ||
      toolName.endsWith('_patch');
    if (!isFileTool) continue;

    const obj = parseArgsObject(t.args);
    if (!obj) continue;

    // Handle apply_patch multi-file patches if present
    const patchStr =
      typeof obj.patch === 'string'
        ? obj.patch
        : typeof obj.diff === 'string'
          ? obj.diff
          : typeof obj.input === 'string' && obj.input.includes('*** Update File:')
            ? obj.input
            : null;

    const rawPath: string | undefined =
      obj.path ?? obj.file_path ?? obj.target_file ?? obj.TargetFile ?? obj.filename;

    if (!rawPath && patchStr) {
      const fileMatch = /\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+([^\n]+)/.exec(patchStr);
      const inferred = fileMatch?.[1]?.trim() || 'patch';
      const stats = extractDiffLinesFromPatch(patchStr);
      const basename = inferred.split('/').pop() || inferred;
      const existing = byPath.get(inferred);
      if (existing) {
        existing.added += stats.added;
        existing.deleted += stats.deleted;
        existing.diffLines.push(...stats.lines);
      } else {
        byPath.set(inferred, {
          path: inferred,
          basename,
          added: stats.added,
          deleted: stats.deleted,
          diffLines: stats.lines,
        });
      }
      continue;
    }

    if (!rawPath || typeof rawPath !== 'string') continue;

    let added = 0;
    let deleted = 0;
    const diffLines: string[] = [];

    if (patchStr) {
      const stats = extractDiffLinesFromPatch(patchStr);
      added = stats.added;
      deleted = stats.deleted;
      diffLines.push(...stats.lines);
    } else if (
      obj.old_string !== undefined ||
      obj.new_string !== undefined ||
      obj.TargetContent !== undefined ||
      obj.ReplacementContent !== undefined ||
      obj.old_text !== undefined ||
      obj.new_text !== undefined
    ) {
      const oldStr = String(obj.old_string ?? obj.TargetContent ?? obj.old_text ?? '');
      const newStr = String(obj.new_string ?? obj.ReplacementContent ?? obj.new_text ?? '');
      deleted = lineCount(oldStr);
      added = lineCount(newStr);
      if (oldStr) diffLines.push(...oldStr.split('\n').slice(0, 30).map((l) => `- ${l}`));
      if (newStr) diffLines.push(...newStr.split('\n').slice(0, 30).map((l) => `+ ${l}`));
    } else if (Array.isArray(obj.ReplacementChunks)) {
      for (const ch of obj.ReplacementChunks) {
        const oldStr = String(ch.TargetContent ?? '');
        const newStr = String(ch.ReplacementContent ?? '');
        deleted += lineCount(oldStr);
        added += lineCount(newStr);
        if (oldStr) diffLines.push(...oldStr.split('\n').slice(0, 15).map((l) => `- ${l}`));
        if (newStr) diffLines.push(...newStr.split('\n').slice(0, 15).map((l) => `+ ${l}`));
      }
    } else if (typeof obj.content === 'string' || typeof obj.CodeContent === 'string') {
      const content = String(obj.content ?? obj.CodeContent ?? '');
      added = lineCount(content);
      diffLines.push(...content.split('\n').slice(0, 36).map((l) => `+ ${l}`));
    } else if (toolName.includes('delete')) {
      deleted = 1;
      diffLines.push(`- [删除文件] ${rawPath}`);
    }

    const basename = rawPath.split('/').pop() || rawPath;
    const existing = byPath.get(rawPath);
    if (existing) {
      existing.added += added;
      existing.deleted += deleted;
      if (existing.diffLines.length < 100) existing.diffLines.push(...diffLines);
    } else {
      byPath.set(rawPath, {
        path: rawPath,
        basename,
        added,
        deleted,
        diffLines: diffLines.slice(0, 100),
      });
    }
  }

  return Array.from(byPath.values());
}

/**
 * Compact inline file changes summary card rendered beneath an assistant reply (DS-Bot ChangesCard).
 * Click to expand inline syntax-colored diff preview or jump to the Workspace inspector tab.
 */
export function InlineChangesCard({ tools }: { tools: ToolCallTrace[] }) {
  const [expanded, setExpanded] = useState(false);
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);
  const setRightPanelTab = useUiStore((s) => s.setRightPanelTab);

  const files = useMemo(() => extractTurnFileChanges(tools), [tools]);
  if (files.length === 0) return null;

  const totalAdded = files.reduce((s, f) => s + f.added, 0);
  const totalDeleted = files.reduce((s, f) => s + f.deleted, 0);
  const shown = files.slice(0, 3);
  const rest = files.length - shown.length;

  return (
    <div className="mt-2.5 max-w-[580px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden transition-colors hover:border-[var(--border-strong)]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-2 text-left cursor-pointer"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <FileDiff className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <span className="font-medium text-[var(--text-primary)]">
              已修改 {files.length} 个文件
            </span>
            {totalAdded > 0 && (
              <span className="font-mono-code text-[11.5px] font-medium text-[var(--ok)] tabular-nums">
                +{totalAdded}
              </span>
            )}
            {totalDeleted > 0 && (
              <span className="font-mono-code text-[11.5px] font-medium text-[var(--err)] tabular-nums">
                −{totalDeleted}
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] shrink-0">
            <span>{expanded ? '收起' : '查看变更'}</span>
            <ChevronDown className={cn('w-3 h-3 transition-transform', expanded && 'rotate-180')} />
          </span>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
          {shown.map((f) => (
            <span key={f.path} title={f.path} className="font-mono-code truncate max-w-[200px]">
              {f.basename}
            </span>
          ))}
          {rest > 0 && <span className="text-[var(--text-muted)]">等 {rest} 个</span>}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
          {files.map((f) => (
            <div key={f.path} className="p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-mono-code font-medium text-[var(--text-primary)] truncate" title={f.path}>
                  {f.path}
                </span>
                <span className="shrink-0 font-mono-code tabular-nums space-x-1.5">
                  {f.added > 0 && <span className="text-[var(--ok)]">+{f.added}</span>}
                  {f.deleted > 0 && <span className="text-[var(--err)]">−{f.deleted}</span>}
                </span>
              </div>
              {f.diffLines.length > 0 && (
                <pre className="max-h-52 overflow-auto rounded-lg bg-[var(--code-bg)] p-2 text-[11px] leading-relaxed font-mono-code">
                  {f.diffLines.map((line, i) => (
                    <div
                      key={i}
                      className={cn(
                        'whitespace-pre-wrap break-all px-1 rounded-[2px]',
                        line.startsWith('+')
                          ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                          : line.startsWith('-')
                            ? 'bg-[var(--err-soft)] text-[var(--err)]'
                            : 'text-[var(--text-secondary)]',
                      )}
                    >
                      {line}
                    </div>
                  ))}
                </pre>
              )}
            </div>
          ))}
          <div className="flex justify-end px-2.5 py-1.5 bg-[var(--bg-panel)]">
            <button
              type="button"
              onClick={() => {
                setRightPanelOpen(true);
                setRightPanelTab('workspace');
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
            >
              <span>在右侧工作区查看完整 Git 变更</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
