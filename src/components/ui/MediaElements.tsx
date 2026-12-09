import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  File,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  RefreshCw,
  X,
  ZoomIn,
} from 'lucide-react';
import { apiGet } from '@/lib/api';
import {
  ARCHIVE_EXT_RE,
  DOC_EXT_RE,
  PDF_EXT_RE,
  SPREADSHEET_EXT_RE,
  classifyMediaPath,
  downloadDataOrUrl,
  downloadServerFile,
  fetchServerImageSrc,
  fetchServerMediaStreamSrc,
  getFileExtLabel,
  getFileName,
  isLocalServerPath,
  normalizeLocalPath,
} from '@/lib/media';
import { cn } from '@/lib/cn';
import { toast } from 'sonner';

function FileTypeIcon({ filePath, className }: { filePath: string; className?: string }) {
  const clean = filePath.split('?')[0];
  if (SPREADSHEET_EXT_RE.test(clean)) {
    return (
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 shrink-0', className)}>
        <FileSpreadsheet className="w-4 h-4" />
      </div>
    );
  }
  if (PDF_EXT_RE.test(clean)) {
    return (
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 shrink-0', className)}>
        <FileText className="w-4 h-4" />
      </div>
    );
  }
  if (ARCHIVE_EXT_RE.test(clean)) {
    return (
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 shrink-0', className)}>
        <FileArchive className="w-4 h-4" />
      </div>
    );
  }
  if (DOC_EXT_RE.test(clean)) {
    return (
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 shrink-0', className)}>
        <FileText className="w-4 h-4" />
      </div>
    );
  }
  if (/\.(py|ts|tsx|js|jsx|json|yaml|yml|sh|sql|html|css|md|go|rs|java|cpp|c)$/i.test(clean)) {
    return (
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-strong)] shrink-0', className)}>
        <FileCode2 className="w-4 h-4" />
      </div>
    );
  }
  return (
    <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-secondary)] shrink-0', className)}>
      <File className="w-4 h-4" />
    </div>
  );
}

export function ImageLightboxModal({
  open,
  src,
  filename,
  subtitle,
  onClose,
  onDownload,
  downloading,
}: {
  open: boolean;
  src: string;
  filename: string;
  subtitle?: string;
  onClose: () => void;
  onDownload: () => void;
  downloading?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={filename}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm p-4 sm:p-8"
    >
      {/* Top Toolbar */}
      <div className="mb-3 flex w-full max-w-5xl items-center justify-between gap-3 rounded-2xl bg-black/55 border border-white/15 px-4 py-2.5 text-white backdrop-blur-md">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{filename}</div>
          {subtitle && <div className="truncate text-[11px] text-white/65 font-mono-code">{subtitle}</div>}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {subtitle && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(subtitle).then(() => {
                  setCopied(true);
                  toast.success('已复制路径');
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? '已复制' : '复制路径'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDownload}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-neutral-900 hover:bg-neutral-100 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>下载原图</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭大图预览"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Image */}
      <div
        className="flex max-h-[82vh] max-w-5xl items-center justify-center overflow-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <img
          src={src}
          alt={filename}
          className="max-h-[80vh] max-w-full rounded-xl object-contain shadow-2xl border border-white/15 bg-black/20"
        />
      </div>
    </div>,
    document.body,
  );
}

/**
 * Interactive image card with click-to-zoom lightbox + reliable Download button
 * (works for data URLs, remote URLs, and server-side file paths without Chrome data-URL navigation blocks!).
 */
export function ZoomableImage({
  src,
  alt,
  filename,
  subtitle,
  profile,
  sessionId,
  maxHeightClass = 'max-h-[380px]',
  maxWidthClass = 'max-w-full',
  className,
}: {
  src: string;
  alt?: string;
  filename?: string;
  subtitle?: string;
  profile?: string;
  sessionId?: string;
  maxHeightClass?: string;
  maxWidthClass?: string;
  className?: string;
}) {
  if (isLocalServerPath(src)) {
    return (
      <InlineMediaCard
        path={normalizeLocalPath(src)}
        profile={profile}
        sessionId={sessionId}
      />
    );
  }

  return (
    <ZoomableDirectImage
      src={src}
      alt={alt}
      filename={filename}
      subtitle={subtitle}
      profile={profile}
      sessionId={sessionId}
      maxHeightClass={maxHeightClass}
      maxWidthClass={maxWidthClass}
      className={className}
    />
  );
}

function ZoomableDirectImage({
  src,
  alt,
  filename,
  subtitle,
  profile,
  sessionId,
  maxHeightClass,
  maxWidthClass,
  className,
}: {
  src: string;
  alt?: string;
  filename?: string;
  subtitle?: string;
  profile?: string;
  sessionId?: string;
  maxHeightClass: string;
  maxWidthClass: string;
  className?: string;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const displayName = filename || alt || (src.startsWith('data:') ? '图片' : getFileName(src, 'image'));

  const handleDownload = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadDataOrUrl(src, { profile, sessionId, filename: displayName });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <div
        className={cn(
          'group/img relative my-2 inline-block overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] hover:border-[var(--border-strong)] transition-colors',
          className,
        )}
      >
        <img
          src={src}
          alt={displayName}
          onClick={() => setLightboxOpen(true)}
          className={cn('block object-contain cursor-zoom-in', maxHeightClass, maxWidthClass)}
        />
        <div className="pointer-events-none absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover/img:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            title="查看大图"
            aria-label="查看大图"
            className="pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-lg bg-black/65 text-white backdrop-blur-sm hover:bg-black/80 transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => void handleDownload(e)}
            disabled={downloading}
            title={`下载 ${displayName}`}
            aria-label={`下载 ${displayName}`}
            className="pointer-events-auto inline-flex h-7 items-center gap-1 rounded-lg bg-black/65 px-2 text-[11px] font-medium text-white backdrop-blur-sm hover:bg-black/80 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {downloading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            <span>下载</span>
          </button>
        </div>
      </div>

      <ImageLightboxModal
        open={lightboxOpen}
        src={src}
        filename={displayName}
        subtitle={subtitle}
        onClose={() => setLightboxOpen(false)}
        onDownload={() => void handleDownload()}
        downloading={downloading}
      />
    </>
  );
}

/**
 * Renders a `MEDIA:/path/to/...` attachment inline:
 * - Images -> auto-loaded inline preview + lightbox + download + copy path
 * - Audio/Video -> inline native media player + download
 * - Documents/Spreadsheets/Archives/Files -> rich downloadable attachment card
 */
export function InlineMediaCard({
  path,
  profile,
  sessionId,
}: {
  path: string;
  profile?: string;
  sessionId?: string;
}) {
  const cleanPath = normalizeLocalPath(path);
  const kind = classifyMediaPath(cleanPath);
  const fileName = getFileName(cleanPath, 'attachment');
  const extLabel = getFileExtLabel(fileName);

  const [mediaSrc, setMediaSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(kind === 'image' || kind === 'audio' || kind === 'video');
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (kind === 'file') return;
    let cancelled = false;
    setLoading(true);
    setLoadErr(null);

    const loader =
      kind === 'image'
        ? fetchServerImageSrc(cleanPath, { profile, sessionId })
        : fetchServerMediaStreamSrc(cleanPath, { profile, sessionId });

    void loader
      .then((url) => {
        if (!cancelled) {
          setMediaSrc(url);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadErr((err as Error).message || '加载失败');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cleanPath, kind, profile, sessionId, reloadTick]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadServerFile(cleanPath, { profile, sessionId, filename: fileName });
    } catch {
      // toast handled in downloadServerFile
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyPath = () => {
    void navigator.clipboard.writeText(cleanPath).then(() => {
      setCopied(true);
      toast.success('已复制文件路径');
      setTimeout(() => setCopied(false), 1500);
    });
  };

  // 1) Inline Image Preview Card
  if (kind === 'image') {
    return (
      <>
        <div
          data-media-card="image"
          className="my-2.5 inline-flex max-w-full flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] hover:border-[var(--border-strong)] transition-colors"
        >
          {loading ? (
            <div className="flex h-44 w-72 max-w-full items-center justify-center gap-2 bg-[var(--bg-surface-2)]/60 text-xs text-[var(--text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在加载图片…</span>
            </div>
          ) : mediaSrc ? (
            <div className="group/mimg relative bg-[var(--bg-panel)]/40">
              <img
                src={mediaSrc}
                alt={fileName}
                onClick={() => setLightboxOpen(true)}
                className="block max-h-[420px] max-w-full object-contain cursor-zoom-in"
              />
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                title="查看大图"
                aria-label="查看大图"
                className="absolute top-2.5 right-2.5 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-black/60 text-white opacity-0 group-hover/mimg:opacity-100 hover:bg-black/80 backdrop-blur-sm transition-opacity cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 bg-[var(--bg-surface-2)]/60 px-3.5 py-3 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 min-w-0">
                <ImageIcon className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <span className="truncate">图片预览暂不可用{loadErr ? `（${loadErr}）` : ''}</span>
              </div>
              <button
                type="button"
                onClick={() => setReloadTick((t) => t + 1)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" /> 重试
              </button>
            </div>
          )}

          {/* Crisp bottom caption & action bar */}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span title={cleanPath} className="truncate font-medium text-[var(--text-primary)]">
                {fileName}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCopyPath}
                title="复制服务器路径"
                aria-label="复制服务器路径"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[var(--ok)]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void handleDownload()}
                disabled={downloading}
                title={`下载 ${fileName}`}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--bg-surface-2)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-active)] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {downloading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                <span>下载图片</span>
              </button>
            </div>
          </div>
        </div>

        {mediaSrc && (
          <ImageLightboxModal
            open={lightboxOpen}
            src={mediaSrc}
            filename={fileName}
            subtitle={cleanPath}
            onClose={() => setLightboxOpen(false)}
            onDownload={() => void handleDownload()}
            downloading={downloading}
          />
        )}
      </>
    );
  }

  // 2) Audio / Video Player Card
  if (kind === 'audio' || kind === 'video') {
    return (
      <div
        data-media-card={kind}
        className="my-2.5 max-w-lg overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]"
      >
        {loading ? (
          <div className="flex items-center gap-2 px-3.5 py-3 text-xs text-[var(--text-muted)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>正在加载媒体…</span>
          </div>
        ) : mediaSrc ? (
          kind === 'video' ? (
            <video src={mediaSrc} controls className="max-h-80 w-full bg-black" />
          ) : (
            <div className="px-3 pt-3">
              <audio src={mediaSrc} controls className="w-full h-9" />
            </div>
          )
        ) : null}

        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {kind === 'video' ? (
              <Film className="w-4 h-4 text-[var(--accent)] shrink-0" />
            ) : (
              <Music className="w-4 h-4 text-[var(--accent)] shrink-0" />
            )}
            <span title={cleanPath} className="truncate font-medium text-[var(--text-primary)]">
              {fileName}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--bg-surface-2)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-active)] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
          >
            {downloading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            <span>下载</span>
          </button>
        </div>
      </div>
    );
  }

  // 3) Downloadable File Attachment Card (.xlsx, .pdf, .csv, .zip, .py, etc.)
  return (
    <div
      data-media-card="file"
      className="my-2 flex max-w-xl items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 shadow-[var(--shadow-card)] hover:border-[var(--border-strong)] transition-colors"
    >
      <FileTypeIcon filePath={cleanPath} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span title={fileName} className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
            {fileName}
          </span>
          <span className="rounded-md bg-[var(--bg-surface-2)] px-1.5 py-[1px] text-[10px] font-semibold tracking-wide text-[var(--text-muted)] shrink-0">
            {extLabel}
          </span>
        </div>
        <div title={cleanPath} className="mt-0.5 truncate font-mono-code text-[11px] text-[var(--text-muted)]">
          {cleanPath}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={handleCopyPath}
          title="复制文件路径"
          aria-label="复制文件路径"
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[var(--ok)]" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          title={`下载 ${fileName}`}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-ink-btn px-3 text-xs font-medium hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer shadow-xs"
        >
          {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          <span>下载</span>
        </button>
      </div>
    </div>
  );
}

const GITHUB_PR_RE = /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i;
const LINEAR_ISSUE_RE = /^https?:\/\/linear\.app\/([A-Za-z0-9_.-]+)\/issue\/([A-Z][A-Z0-9]*-\d+)(?:[/?#].*)?$/i;

interface LinkStatusMeta {
  shortLabel: string;
  title?: string;
  state?: string;
  tone: 'ok' | 'merged' | 'err' | 'neutral';
}
const linkStatusCache = new Map<string, LinkStatusMeta | null>();

function useLiveExternalLinkChip(href?: string, profile?: string): LinkStatusMeta | null {
  const [meta, setMeta] = useState<LinkStatusMeta | null>(() => (href ? linkStatusCache.get(href) ?? null : null));

  useEffect(() => {
    if (!href) return undefined;
    if (linkStatusCache.has(href)) {
      setMeta(linkStatusCache.get(href) ?? null);
      return undefined;
    }
    const prMatch = href.match(GITHUB_PR_RE);
    const linMatch = !prMatch ? href.match(LINEAR_ISSUE_RE) : null;
    if (!prMatch && !linMatch) return undefined;

    let cancelled = false;
    const run = async () => {
      try {
        if (prMatch) {
          const [, owner, repo, num] = prMatch;
          const qs = new URLSearchParams({ owner, repo, number: num });
          if (profile && profile !== 'default') qs.set('profile', profile);
          const data = await apiGet<Record<string, any>>(`/api/git/github-pr?${qs.toString()}`);
          const rawState = String(data?.state || (data?.merged ? 'merged' : 'open')).toLowerCase();
          const tone: LinkStatusMeta['tone'] =
            data?.merged || rawState === 'merged'
              ? 'merged'
              : rawState === 'open'
                ? 'ok'
                : rawState === 'closed'
                  ? 'err'
                  : 'neutral';
          const out: LinkStatusMeta = {
            shortLabel: `PR #${num}`,
            title: typeof data?.title === 'string' ? data.title : undefined,
            state: data?.merged ? 'Merged' : rawState === 'open' ? 'Open' : rawState === 'closed' ? 'Closed' : rawState,
            tone,
          };
          linkStatusCache.set(href, out);
          if (!cancelled) setMeta(out);
        } else if (linMatch) {
          const [, workspace, identifier] = linMatch;
          const qs = new URLSearchParams({ workspace, identifier });
          if (profile && profile !== 'default') qs.set('profile', profile);
          const data = await apiGet<Record<string, any>>(`/api/linear/issue?${qs.toString()}`);
          const stateName = String(data?.state?.name ?? data?.state ?? '');
          const stateType = String(data?.state?.type ?? '').toLowerCase();
          const tone: LinkStatusMeta['tone'] =
            stateType === 'completed'
              ? 'merged'
              : stateType === 'canceled'
                ? 'err'
                : stateType === 'started'
                  ? 'ok'
                  : 'neutral';
          const out: LinkStatusMeta = {
            shortLabel: identifier.toUpperCase(),
            title: typeof data?.title === 'string' ? data.title : undefined,
            state: stateName || undefined,
            tone,
          };
          linkStatusCache.set(href, out);
          if (!cancelled) setMeta(out);
        }
      } catch {
        linkStatusCache.set(href, null);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [href, profile]);

  return meta;
}

/** Inline link that intercepts local server paths for 1-click download, enriches GitHub PR / Linear links (Hermes 1.0.0), and adds quick download for downloadable URLs. */
export function SmartMarkdownLink({
  href,
  children,
  profile,
  sessionId,
  downloadableUrl = false,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  profile?: string;
  sessionId?: string;
  downloadableUrl?: boolean;
}) {
  const [downloading, setDownloading] = useState(false);
  const liveChip = useLiveExternalLinkChip(href, profile);

  if (href && isLocalServerPath(href)) {
    const clean = normalizeLocalPath(href);
    return (
      <button
        type="button"
        disabled={downloading}
        onClick={async (e) => {
          e.preventDefault();
          if (downloading) return;
          setDownloading(true);
          try {
            await downloadServerFile(clean, { profile, sessionId });
          } finally {
            setDownloading(false);
          }
        }}
        title={`点击下载 ${clean}`}
        className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[0.9em] font-medium text-[var(--accent-strong)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer align-baseline"
      >
        {downloading ? <Loader2 className="w-3 h-3 animate-spin shrink-0" /> : <Download className="w-3 h-3 shrink-0" />}
        <span>{children}</span>
      </button>
    );
  }

  if (href && liveChip) {
    const dotCls =
      liveChip.tone === 'merged'
        ? 'bg-violet-500'
        : liveChip.tone === 'ok'
          ? 'bg-emerald-500'
          : liveChip.tone === 'err'
            ? 'bg-rose-500'
            : 'bg-[var(--text-muted)]';
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={liveChip.title ? `${liveChip.shortLabel}${liveChip.state ? ` (${liveChip.state})` : ''} · ${liveChip.title}` : href}
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[0.86em] font-medium text-[var(--text-primary)] no-underline hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] transition-colors align-baseline mx-0.5"
        {...rest}
      >
        <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', dotCls)} />
        <span className="font-mono-code text-[0.92em] font-semibold">{liveChip.shortLabel}</span>
        {liveChip.state && (
          <span className="text-[0.85em] text-[var(--text-muted)]">{liveChip.state}</span>
        )}
      </a>
    );
  }

  return (
    <span className="inline-flex items-baseline gap-1 flex-wrap">
      <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>
        {children}
      </a>
      {href && downloadableUrl && (
        <button
          type="button"
          disabled={downloading}
          onClick={async (e) => {
            e.preventDefault();
            if (downloading) return;
            setDownloading(true);
            try {
              await downloadDataOrUrl(href, { profile, sessionId });
            } finally {
              setDownloading(false);
            }
          }}
          title={`下载 ${getFileName(href)}`}
          aria-label={`下载 ${getFileName(href)}`}
          className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer align-middle"
        >
          {downloading ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Download className="w-3 h-3" />
          )}
        </button>
      )}
    </span>
  );
}

/** Clean binary-file placeholder inside preview modals with prominent Download action. */
export function BinaryFilePreviewCard({
  filePath,
  profile,
  sessionId,
}: {
  filePath: string;
  profile?: string;
  sessionId?: string;
}) {
  const [downloading, setDownloading] = useState(false);
  const fileName = getFileName(filePath);
  const extLabel = getFileExtLabel(fileName);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadServerFile(filePath, { profile, sessionId, filename: fileName });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] py-10 px-6 text-center space-y-3">
      <FileTypeIcon filePath={filePath} className="h-12 w-12 rounded-2xl" />
      <div className="space-y-1 max-w-md">
        <div className="flex items-center justify-center gap-1.5">
          <span className="text-sm font-semibold text-[var(--text-primary)] break-all">{fileName}</span>
          <span className="rounded-md bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)] shrink-0">
            {extLabel}
          </span>
        </div>
        <p className="text-xs text-[var(--text-muted)]">此文件为二进制格式，暂不支持在线文本预览，可直接下载到本地查看。</p>
      </div>
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-ink-btn px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer shadow-xs"
        >
          {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          <span>下载到本地</span>
        </button>
        {/^https?:\/\//i.test(filePath) && (
          <a
            href={filePath}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>新窗口打开</span>
          </a>
        )}
      </div>
    </div>
  );
}
