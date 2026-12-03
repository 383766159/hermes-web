import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  Download,
  FileCode2,
  Folder,
  FolderPlus,
  GitBranch,
  RefreshCw,
  Save,
} from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { asList, formatBytes } from '@/lib/format';
import { downloadServerFile } from '@/lib/media';
import type { FsEntry } from '@/types/gateway';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { BinaryFilePreviewCard } from '@/components/ui/MediaElements';
import { toast } from 'sonner';

export function FilesGitPanel() {
  const [subTab, setSubTab] = useState<'files' | 'git'>('files');
  const [dirPath, setDirPath] = useState('');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [editorText, setEditorText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);

  const { data: cwdData } = useQuery({
    queryKey: ['fs-default-cwd'],
    queryFn: () => apiGet<{ cwd: string; branch?: string }>('/api/fs/default-cwd'),
    staleTime: 120_000,
  });

  const currentDir = dirPath || cwdData?.cwd || '/home/ubuntu';

  const { data: entries = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ['tools-fs-list', currentDir],
    queryFn: async () => {
      const res = await apiGet<{ entries?: FsEntry[] }>(`/api/fs/list?path=${encodeURIComponent(currentDir)}`);
      return (res?.entries ?? []).sort((a, b) => {
        const ad = a.isDirectory || a.is_directory ? 1 : 0;
        const bd = b.isDirectory || b.is_directory ? 1 : 0;
        if (ad !== bd) return bd - ad;
        return a.name.localeCompare(b.name);
      });
    },
    enabled: Boolean(currentDir),
  });

  const { data: fileContent, isLoading: fileLoading } = useQuery({
    queryKey: ['tools-fs-read', selectedFile],
    queryFn: async () => {
      if (!selectedFile) return null;
      if (/\.(png|jpe?g|gif|webp|svg)$/i.test(selectedFile)) {
        const r = await apiGet<{ dataUrl?: string }>(`/api/fs/read-data-url?path=${encodeURIComponent(selectedFile)}`);
        return { isImage: true as const, dataUrl: r?.dataUrl };
      }
      const r = await apiGet<{ text?: string; binary?: boolean; byteSize?: number; language?: string }>(
        `/api/fs/read-text?path=${encodeURIComponent(selectedFile)}`,
      );
      setEditorText(r?.text ?? '');
      setDirty(false);
      return { isImage: false as const, ...r };
    },
    enabled: Boolean(selectedFile),
  });

  const { data: gitStatus, refetch: refetchGit } = useQuery({
    queryKey: ['tools-git-status', currentDir],
    queryFn: () => apiGet<any>(`/api/git/status?path=${encodeURIComponent(currentDir)}`),
    enabled: subTab === 'git' && Boolean(currentDir),
  });

  const { data: gitDiff } = useQuery({
    queryKey: ['tools-git-diff', currentDir, selectedDiffFile],
    queryFn: () =>
      apiGet<{ diff?: string; patch?: string }>(
        `/api/git/file-diff?path=${encodeURIComponent(currentDir)}&file=${encodeURIComponent(selectedDiffFile!)}`,
      ),
    enabled: subTab === 'git' && Boolean(selectedDiffFile),
  });

  const gitFiles = useMemo(() => {
    if (!gitStatus) return [];
    const arr = asList<any>(gitStatus.files ?? gitStatus.entries ?? gitStatus.changes ?? []);
    return arr.map((f) => ({
      path: typeof f === 'string' ? f : f.path || f.file || f.name || '',
      status: typeof f === 'string' ? 'M' : f.status || f.xy || 'M',
    }));
  }, [gitStatus]);

  const goUp = () => {
    const clean = currentDir.replace(/\/+$/, '');
    const idx = clean.lastIndexOf('/');
    if (idx > 0) setDirPath(clean.slice(0, idx));
    else if (idx === 0) setDirPath('/');
  };

  const handleSave = async () => {
    if (!selectedFile) return;
    setSaving(true);
    try {
      await apiPost('/api/fs/write-text', { path: selectedFile, content: editorText });
      setDirty(false);
      toast.success('文件已保存');
    } catch (err) {
      toast.error(`保存失败：${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleMkdir = async () => {
    const name = window.prompt('输入新建文件夹名称');
    if (!name?.trim()) return;
    try {
      await apiPost('/api/files/mkdir', { path: `${currentDir.replace(/\/+$/, '')}/${name.trim()}` });
      void refetch();
      toast.success('已新建目录');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Explorer */}
      <aside className="w-72 border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col shrink-0">
        <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2">
          <div className="grid grid-cols-2 rounded-lg bg-[var(--bg-surface-2)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('files')}
              className={`rounded-md py-1 font-medium cursor-pointer ${subTab === 'files' ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
            >
              文件树
            </button>
            <button
              type="button"
              onClick={() => setSubTab('git')}
              className={`rounded-md py-1 font-medium cursor-pointer ${subTab === 'git' ? 'bg-[var(--bg-surface)] shadow-xs text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
            >
              Git 变更
            </button>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2 py-1">
            <button type="button" onClick={goUp} title="上一级" className="p-0.5 hover:text-[var(--text-primary)] cursor-pointer">
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              value={currentDir}
              onChange={(e) => setDirPath(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-[11px] font-mono-code text-[var(--text-secondary)] focus:outline-none"
            />
            <button type="button" onClick={() => void handleMkdir()} title="新建目录" className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => (subTab === 'files' ? void refetch() : void refetchGit())} className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
              <RefreshCw className={`w-3 h-3 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 text-xs">
          {subTab === 'files' ? (
            isLoading ? (
              <div className="space-y-1.5 p-1">
                <Skeleton className="h-7 w-full" />
                <Skeleton className="h-7 w-full" />
                <Skeleton className="h-7 w-full" />
              </div>
            ) : (
              <div className="space-y-0.5">
                {entries.map((entry) => {
                  const isDir = Boolean(entry.isDirectory || entry.is_directory);
                  const active = selectedFile === entry.path;
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => (isDir ? setDirPath(entry.path) : setSelectedFile(entry.path))}
                      className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer ${
                        active ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]' : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {isDir ? <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" /> : <FileCode2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />}
                      <span className="flex-1 truncate">{entry.name}</span>
                    </button>
                  );
                })}
              </div>
            )
          ) : gitFiles.length === 0 ? (
            <div className="py-10 text-center text-[var(--text-muted)]">无未提交的变更</div>
          ) : (
            <div className="space-y-0.5">
              {gitStatus?.branch && (
                <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-mono-code text-[var(--text-muted)]">
                  <GitBranch className="w-3 h-3" /> {gitStatus.branch}
                </div>
              )}
              {gitFiles.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedDiffFile(f.path)}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left cursor-pointer ${
                    selectedDiffFile === f.path ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="truncate font-mono-code">{f.path}</span>
                  <Badge tone="warn">{f.status}</Badge>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Right Editor / Diff Viewer */}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
        {subTab === 'git' ? (
          selectedDiffFile ? (
            <>
              <div className="flex h-11 items-center justify-between border-b border-[var(--border-subtle)] px-4 text-xs font-mono-code">
                <span className="truncate">{selectedDiffFile}</span>
              </div>
              <pre className="flex-1 overflow-auto p-4 text-xs font-mono-code leading-relaxed whitespace-pre-wrap bg-[var(--code-bg)]">
                {(gitDiff?.diff || gitDiff?.patch || '正在加载 Diff…').split('\n').map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.startsWith('+') && !line.startsWith('+++')
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'bg-rose-500/12 text-rose-700 dark:text-rose-400'
                          : line.startsWith('@@')
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-[var(--text-secondary)]'
                    }
                  >
                    {line}
                  </div>
                ))}
              </pre>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <EmptyState icon={<GitBranch className="w-5 h-5" />} title="选择变更文件查看 Diff" description="在左侧 Git 变更列表中点击文件以对比差异。" />
            </div>
          )
        ) : !selectedFile ? (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState icon={<FileCode2 className="w-5 h-5" />} title="选择一个文件" description="支持文本在线编辑保存与图片内联预览。" />
          </div>
        ) : fileLoading ? (
          <div className="p-6"><Skeleton className="h-80 w-full" /></div>
        ) : fileContent?.isImage ? (
          <>
            <div className="flex h-11 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 shrink-0">
              <span className="font-mono-code truncate text-xs text-[var(--text-primary)]">{selectedFile}</span>
              <Button
                variant="secondary"
                size="xs"
                loading={downloading}
                onClick={async () => {
                  setDownloading(true);
                  try {
                    await downloadServerFile(selectedFile);
                  } finally {
                    setDownloading(false);
                  }
                }}
              >
                <Download className="w-3 h-3" /> 下载图片
              </Button>
            </div>
            <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
              <img src={fileContent.dataUrl} alt={selectedFile} className="max-h-full max-w-full rounded-xl border border-[var(--border-subtle)]" />
            </div>
          </>
        ) : (
          <>
            <div className="flex h-11 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 shrink-0">
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <span className="font-mono-code truncate text-[var(--text-primary)]">{selectedFile}</span>
                {fileContent?.byteSize !== undefined && (
                  <span className="text-[var(--text-muted)] shrink-0">{formatBytes(fileContent.byteSize)}</span>
                )}
                {dirty && <Badge tone="warn">未保存</Badge>}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant="secondary"
                  size="xs"
                  loading={downloading}
                  onClick={async () => {
                    setDownloading(true);
                    try {
                      await downloadServerFile(selectedFile);
                    } finally {
                      setDownloading(false);
                    }
                  }}
                >
                  <Download className="w-3 h-3" /> 下载
                </Button>
                {!fileContent?.binary && (
                  <Button variant="primary" size="xs" loading={saving} disabled={!dirty} onClick={() => void handleSave()}>
                    <Save className="w-3 h-3" /> 保存
                  </Button>
                )}
              </div>
            </div>
            {fileContent?.binary ? (
              <div className="flex-1 flex items-center justify-center p-6">
                <BinaryFilePreviewCard filePath={selectedFile} />
              </div>
            ) : (
              <textarea
                value={editorText}
                onChange={(e) => {
                  setEditorText(e.target.value);
                  setDirty(true);
                }}
                spellCheck={false}
                className="flex-1 w-full resize-none bg-[var(--code-bg)] p-4 text-[13px] font-mono-code leading-relaxed text-[var(--text-primary)] focus:outline-none"
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
