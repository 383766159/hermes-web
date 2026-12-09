import { apiGet, apiGetBlob, isSameOrigin, trimSlash } from '@/lib/api';
import { isNativeAndroid, saveBlobToNativeAndroid, saveDataUrlToNativeAndroid } from '@/lib/nativeBridge';
import { useAuthStore } from '@/stores/authStore';
import { toast } from 'sonner';

export const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;
export const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i;
export const VIDEO_EXT_RE = /\.(mp4|webm|mov|mkv|m4v)$/i;
export const SPREADSHEET_EXT_RE = /\.(xlsx|xls|csv|tsv|ods)$/i;
export const PDF_EXT_RE = /\.pdf$/i;
export const ARCHIVE_EXT_RE = /\.(zip|tar|gz|tgz|bz2|xz|7z|rar)$/i;
export const DOC_EXT_RE = /\.(docx?|pptx?|rtf|epub|pages)$/i;
export const DOWNLOADABLE_URL_EXT_RE =
  /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|xlsx?|csv|tsv|docx?|pptx?|zip|tar\.gz|tgz|7z|rar|mp3|wav|ogg|m4a|mp4|webm|mov|json|yaml|yml|xml|txt|md|log)(\?.*)?$/i;

const KNOWN_LOCAL_ROOT_RE =
  /^\/(?:home|opt|var|tmp|etc|srv|root|Users|workspace|data|mnt|Volumes|private)\//;

export interface ServerFileScope {
  profile?: string;
  sessionId?: string;
}

export function normalizeLocalPath(raw: string): string {
  let clean = raw.trim();
  if (
    (clean.startsWith('`') && clean.endsWith('`')) ||
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  if (clean.startsWith('file://')) {
    try {
      clean = decodeURIComponent(clean.replace(/^file:\/\//, ''));
    } catch {
      clean = clean.replace(/^file:\/\//, '');
    }
  }
  // Strip trailing escaped sequences (e.g. `\n`, `\r`, `\t`, `\"` from tool JSON) & sentence punctuation
  clean = clean.replace(/(?:\\[nrt"'\\])+$/g, '');
  clean = clean.replace(/[.,;:!?)'"\]】）》。，！？；：\\]+$/, '');
  return clean;
}

export function isLocalServerPath(raw?: string | null): boolean {
  if (!raw) return false;
  const s = raw.trim();
  if (!s || s.startsWith('//') || /^https?:\/\//i.test(s) || s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('mailto:') || s.startsWith('#')) {
    return false;
  }
  if (s.startsWith('file:///') || s.startsWith('~/')) return true;
  if (KNOWN_LOCAL_ROOT_RE.test(s)) return true;
  // Also match absolute file paths with a clear extension, excluding app routes like /new/...
  if (s.startsWith('/') && !s.startsWith('/new/') && !s.startsWith('/api/') && !s.startsWith('/chat/') && !s.startsWith('/groups/')) {
    const tail = s.split('/').pop() || '';
    if (/\.[A-Za-z0-9]{1,8}$/.test(tail)) return true;
  }
  return false;
}

export function classifyMediaPath(filePath: string): 'image' | 'audio' | 'video' | 'file' {
  const clean = filePath.split('?')[0].split('#')[0];
  if (IMAGE_EXT_RE.test(clean)) return 'image';
  if (AUDIO_EXT_RE.test(clean)) return 'audio';
  if (VIDEO_EXT_RE.test(clean)) return 'video';
  return 'file';
}

export function getFileName(pathOrUrl: string, fallback = 'download'): string {
  const clean = pathOrUrl.split('?')[0].split('#')[0].replace(/\/+$/, '');
  const seg = clean.split(/[\\/]/).pop() || '';
  if (!seg) return fallback;
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export function getFileExtLabel(pathOrName: string): string {
  const name = getFileName(pathOrName, '');
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return 'FILE';
  return name.slice(idx + 1).toUpperCase().slice(0, 8);
}

export function buildFsApiPath(
  endpoint: '/api/fs/download' | '/api/fs/read-data-url' | '/api/files/stream',
  filePath: string,
  scope?: ServerFileScope,
): string {
  const qs = new URLSearchParams({ path: normalizeLocalPath(filePath) });
  if (scope?.profile && scope.profile !== 'default') {
    qs.set('profile', scope.profile);
  }
  if (scope?.sessionId) {
    qs.set('session_id', scope.sessionId);
  }
  return `${endpoint}?${qs.toString()}`;
}

/** Return a direct cookie-authenticated URL when same-origin without token mode; otherwise null. */
export function getSameOriginDirectUrl(apiPath: string): string | null {
  const conn = useAuthStore.getState().connection;
  if (!conn || conn.token) return null;
  if (!isSameOrigin(conn.baseUrl)) return null;
  const normalized = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  return `${trimSlash(window.location.origin)}${normalized}`;
}

const serverImageCache = new Map<string, string>();
const serverImageInflight = new Map<string, Promise<string>>();

/** Load a server-side image file as a displayable data/object URL with caching. */
export async function fetchServerImageSrc(filePath: string, scope?: ServerFileScope): Promise<string> {
  const clean = normalizeLocalPath(filePath);
  const cacheKey = `${scope?.profile || 'default'}:${scope?.sessionId || ''}:${clean}`;
  const cached = serverImageCache.get(cacheKey);
  if (cached) return cached;

  const inflight = serverImageInflight.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const res = await apiGet<{ dataUrl?: string }>(
        buildFsApiPath('/api/fs/read-data-url', clean, scope),
      );
      if (res?.dataUrl) {
        serverImageCache.set(cacheKey, res.dataUrl);
        return res.dataUrl;
      }
    } catch {
      // Fallback to raw binary download (handles images exceeding base64 dataUrl cap)
    }
    const { blob } = await apiGetBlob(buildFsApiPath('/api/fs/download', clean, scope));
    const objectUrl = URL.createObjectURL(blob);
    serverImageCache.set(cacheKey, objectUrl);
    return objectUrl;
  })().finally(() => {
    serverImageInflight.delete(cacheKey);
  });

  serverImageInflight.set(cacheKey, promise);
  return promise;
}

/** Load an audio/video file URL (direct same-origin stream when available, else Blob URL). */
export async function fetchServerMediaStreamSrc(filePath: string, scope?: ServerFileScope): Promise<string> {
  const clean = normalizeLocalPath(filePath);
  const streamApi = buildFsApiPath('/api/files/stream', clean, scope);
  const direct = getSameOriginDirectUrl(streamApi);
  if (direct) return direct;
  const { blob } = await apiGetBlob(buildFsApiPath('/api/fs/download', clean, scope));
  return URL.createObjectURL(blob);
}

function triggerAnchorDownload(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Download any server file through `/api/fs/download` with authenticated Blob fetch. */
export async function downloadServerFile(
  filePath: string,
  scope?: ServerFileScope & { filename?: string },
): Promise<void> {
  const clean = normalizeLocalPath(filePath);
  const filename = scope?.filename || getFileName(clean, 'download');
  try {
    const { blob, contentType } = await apiGetBlob(buildFsApiPath('/api/fs/download', clean, scope));
    if (isNativeAndroid()) {
      const saved = await saveBlobToNativeAndroid(blob, filename, contentType);
      if (saved.ok) {
        toast.success(`已保存至下载目录：${saved.path || filename}`);
        return;
      }
      throw new Error(saved.error || '写入文件失败');
    }
    const objectUrl = URL.createObjectURL(blob);
    triggerAnchorDownload(objectUrl, filename);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    toast.success(`开始下载 ${filename}`);
  } catch (err) {
    toast.error(`下载失败：${(err as Error).message}`);
    throw err;
  }
}

/** Download a data URL, blob URL, local server path, or external HTTP(S) URL. */
export async function downloadDataOrUrl(
  src: string,
  opts?: ServerFileScope & { filename?: string },
): Promise<void> {
  if (!src) return;

  if (src.startsWith('data:')) {
    const mimeMatch = /^data:([^;,]+)/.exec(src);
    const mime = mimeMatch?.[1] || 'application/octet-stream';
    const ext = mime.includes('png')
      ? 'png'
      : mime.includes('jpeg') || mime.includes('jpg')
        ? 'jpg'
        : mime.includes('webp')
          ? 'webp'
          : mime.includes('gif')
            ? 'gif'
            : mime.includes('svg')
              ? 'svg'
              : 'bin';
    const filename = opts?.filename || `image-${Date.now().toString(36)}.${ext}`;
    if (isNativeAndroid()) {
      const saved = saveDataUrlToNativeAndroid(src, filename, mime);
      if (saved.ok) {
        toast.success(`已保存至下载目录：${saved.path || filename}`);
      } else {
        toast.error(`保存失败：${saved.error || '未知错误'}`);
      }
      return;
    }
    triggerAnchorDownload(src, filename);
    toast.success(`开始下载 ${filename}`);
    return;
  }

  if (src.startsWith('blob:')) {
    const filename = opts?.filename || `download-${Date.now().toString(36)}`;
    if (isNativeAndroid()) {
      try {
        const res = await fetch(src);
        const blob = await res.blob();
        const saved = await saveBlobToNativeAndroid(blob, filename, blob.type);
        if (saved.ok) {
          toast.success(`已保存至下载目录：${saved.path || filename}`);
          return;
        }
        throw new Error(saved.error || '保存失败');
      } catch (err) {
        toast.error(`保存失败：${(err as Error).message}`);
        return;
      }
    }
    triggerAnchorDownload(src, filename);
    toast.success(`开始下载 ${filename}`);
    return;
  }

  if (isLocalServerPath(src)) {
    await downloadServerFile(src, opts);
    return;
  }

  // External HTTP(S) URL: try CORS Blob fetch for true attachment download, else open in new tab
  const filename = opts?.filename || getFileName(src, 'download');
  try {
    const res = await fetch(src, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (isNativeAndroid()) {
      const saved = await saveBlobToNativeAndroid(blob, filename, blob.type);
      if (saved.ok) {
        toast.success(`已保存至下载目录：${saved.path || filename}`);
        return;
      }
    }
    const objectUrl = URL.createObjectURL(blob);
    triggerAnchorDownload(objectUrl, filename);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    toast.success(`开始下载 ${filename}`);
  } catch {
    window.open(src, '_blank', 'noopener,noreferrer');
    toast.info('已在新标签页打开，可直接右键保存');
  }
}

export type MarkdownSegment =
  | { type: 'markdown'; content: string }
  | { type: 'media'; path: string };

const STANDALONE_MEDIA_LINE_RE =
  /^\s*[`"']?MEDIA:\s*(`[^`\n]+`|"[^"\n]+"|'[^'\n]+'|(?:file:\/\/\/|~\/|\/)[^\s"'`<>()[\]，。！？；：]+)\s*[`"']?\s*$/;

const INLINE_MEDIA_TOKEN_RE =
  /[`"']?MEDIA:\s*(`[^`\n]+`|"[^"\n]+"|'[^'\n]+'|(?:file:\/\/\/|~\/|\/)[^\s"'`<>()[\]，。！？；：]+)[`"']?/g;

/**
 * Split a markdown block into interleaved markdown text and structured `MEDIA:` directive segments
 * while keeping fenced code blocks (` ``` ` / `~~~`) completely untouched.
 */
export function extractMediaSegments(block: string): MarkdownSegment[] {
  if (!block.includes('MEDIA:')) {
    return [{ type: 'markdown', content: block }];
  }

  const lines = block.split('\n');
  const out: MarkdownSegment[] = [];
  let mdBuf: string[] = [];
  let inFence = false;
  let fenceChar = '';

  const flushMd = () => {
    const joined = mdBuf.join('\n').trim();
    if (joined) out.push({ type: 'markdown', content: joined });
    mdBuf = [];
  };

  for (const line of lines) {
    const fenceMatch = line.match(/^(\s*)(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[2][0];
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      mdBuf.push(line);
      continue;
    }

    if (inFence) {
      mdBuf.push(line);
      continue;
    }

    const standalone = line.match(STANDALONE_MEDIA_LINE_RE);
    if (standalone) {
      const mediaPath = normalizeLocalPath(standalone[1]);
      if (mediaPath) {
        flushMd();
        out.push({ type: 'media', path: mediaPath });
        continue;
      }
    }

    if (line.includes('MEDIA:')) {
      const foundPaths: string[] = [];
      // Skip inline backtick code spans except `MEDIA:...`
      const cleanedLine = line.replace(INLINE_MEDIA_TOKEN_RE, (_m, rawPath: string) => {
        const clean = normalizeLocalPath(rawPath);
        if (clean) {
          foundPaths.push(clean);
          return `\`${getFileName(clean)}\``;
        }
        return _m;
      });
      if (foundPaths.length > 0) {
        if (cleanedLine.trim()) mdBuf.push(cleanedLine);
        flushMd();
        for (const p of foundPaths) {
          out.push({ type: 'media', path: p });
        }
        continue;
      }
    }

    mdBuf.push(line);
  }

  flushMd();
  return out.length > 0 ? out : [{ type: 'markdown', content: block }];
}
