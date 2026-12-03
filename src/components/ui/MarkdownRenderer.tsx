import React, { memo, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';
import { useUiStore } from '@/stores/uiStore';
import { DOWNLOADABLE_URL_EXT_RE, extractMediaSegments } from '@/lib/media';
import { InlineMediaCard, SmartMarkdownLink, ZoomableImage } from '@/components/ui/MediaElements';
import { cn } from '@/lib/cn';

/**
 * Preprocess bare URLs so trailing CJK characters or fullwidth punctuation
 * (like `https://api.example.com/v1）上的`) are NEVER swallowed into the hyperlink.
 */
function sanitizeBareUrls(md: string): string {
  // Split out fenced code blocks & inline code so we never touch code
  const segments = md.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, i) => {
      if (i % 2 === 1) return seg;
      // Rewrite any bare http(s) URL (even right next to CJK chars or fullwidth punctuation)
      // while skipping URLs already inside Markdown links `](...)`, `[...]` or HTML attributes.
      return seg.replace(
        /(?<![(["'=<>])(https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%]+)/g,
        (_match, url: string) => {
          let clean = url;
          let trail = '';
          while (/[.,;:!?)*~_]$/.test(clean)) {
            if (clean.endsWith(')') && (clean.match(/\(/g)?.length ?? 0) >= (clean.match(/\)/g)?.length ?? 0)) break;
            trail = clean.slice(-1) + trail;
            clean = clean.slice(0, -1);
          }
          return `[${clean}](${clean})${trail}`;
        },
      );
    })
    .join('');
}

/**
 * Split markdown into stable top-level blocks (preserving fenced code blocks & math blocks)
 * so streaming tokens only re-parse the final active block while prior blocks stay memoized!
 */
function splitMarkdownBlocks(content: string): string[] {
  const lines = content.split('\n');
  const blocks: string[] = [];
  let buf: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let inMath = false;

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
      buf.push(line);
      continue;
    }

    if (!inFence && line.trim() === '$$') {
      inMath = !inMath;
      buf.push(line);
      continue;
    }

    if (!inFence && !inMath && line.trim() === '' && buf.length > 0) {
      blocks.push(buf.join('\n'));
      buf = [];
    } else {
      buf.push(line);
    }
  }
  if (buf.length > 0) blocks.push(buf.join('\n'));
  return blocks;
}

function CodeBlock({ className, children, ...props }: React.HTMLAttributes<HTMLElement>) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w-]+)/.exec(className || '');
  const lang = langMatch?.[1] || '';
  const codeRef = React.useRef<HTMLElement>(null);

  const isInline = !lang && !String(children).includes('\n');
  if (isInline) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }

  const handleCopy = () => {
    const text = codeRef.current?.innerText ?? String(children);
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--code-bg)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span className="font-mono-code uppercase tracking-wider">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-[var(--ok)]" /> : <Copy className="w-3 h-3" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <div className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono-code">
        <code ref={codeRef} className={cn('hljs', className)} {...props}>
          {children}
        </code>
      </div>
    </div>
  );
}

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatex, [rehypeHighlight, { ignoreMissing: true }] as any];

const MarkdownBlock = memo(function MarkdownBlock({
  block,
  profile,
  sessionId,
  disableMedia = false,
}: {
  block: string;
  profile?: string;
  sessionId?: string;
  disableMedia?: boolean;
}) {
  const segments = useMemo(
    () => (disableMedia ? [{ type: 'markdown' as const, content: block }] : extractMediaSegments(block)),
    [block, disableMedia],
  );

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.type === 'media') {
          return (
            <InlineMediaCard
              key={`media-${i}-${seg.path}`}
              path={seg.path}
              profile={profile}
              sessionId={sessionId}
            />
          );
        }
        const safe = sanitizeBareUrls(seg.content);
        return (
          <ReactMarkdown
            key={`md-${i}`}
            remarkPlugins={REMARK_PLUGINS}
            rehypePlugins={REHYPE_PLUGINS}
            components={{
              code: CodeBlock as any,
              pre: ({ children }) => <>{children}</>,
              a: ({ href, children, ...rest }) => (
                <SmartMarkdownLink
                  href={href}
                  profile={profile}
                  sessionId={sessionId}
                  downloadableUrl={Boolean(href && DOWNLOADABLE_URL_EXT_RE.test(href))}
                  {...rest}
                >
                  {children}
                </SmartMarkdownLink>
              ),
              img: ({ src, alt }) =>
                src ? (
                  <ZoomableImage
                    src={src}
                    alt={alt}
                    profile={profile}
                    sessionId={sessionId}
                  />
                ) : null,
            }}
          >
            {safe}
          </ReactMarkdown>
        );
      })}
    </>
  );
});

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  streaming = false,
  profile,
  sessionId,
  disableMedia = false,
  className,
}: {
  content: string;
  streaming?: boolean;
  profile?: string;
  sessionId?: string;
  disableMedia?: boolean;
  className?: string;
}) {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const resolvedProfile = profile ?? activeProfile;
  const blocks = useMemo(() => splitMarkdownBlocks(content || ''), [content]);

  if (!content) return null;

  return (
    <div className={cn('hermes-md', className)}>
      {blocks.map((block, idx) => (
        <MarkdownBlock
          key={idx}
          block={block}
          profile={resolvedProfile}
          sessionId={sessionId}
          disableMedia={disableMedia}
        />
      ))}
      {streaming && (
        <span className="inline-block w-2 h-4 ml-1 align-middle rounded-sm bg-gradient-accent animate-pulse" />
      )}
    </div>
  );
});
