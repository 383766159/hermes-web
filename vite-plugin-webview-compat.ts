import type { Plugin } from 'vite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const viteRequire = createRequire(require.resolve('vite'));
const twRequire = createRequire(require.resolve('@tailwindcss/vite'));

/**
 * Downlevels Tailwind CSS v4 output for older Android System WebViews (e.g. Chrome 95 on Android 12 / MuMu).
 *
 * Chrome 95 lacks:
 *  - CSS Cascade Layers (`@layer` -> Chrome 99+)
 *  - `oklch()` / `oklab()` colors (-> Chrome 111+)
 *  - Dynamic viewport units `dvh` / `svh` / `lvh` (-> Chrome 108+)
 *  - Individual transform properties `translate:` / `rotate:` / `scale:` (-> Chrome 104+)
 *  - CSS Nesting (-> Chrome 112+)
 *
 * This plugin runs ONLY when `VITE_WEBVIEW_COMPAT=1` (used by `scripts/build-android.sh`),
 * leaving desktop Web production builds 100% untouched.
 */

function splitCssArgs(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of value.trim()) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) {
      if (cur) {
        parts.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

function toTransformFn(prop: string, rawVal: string): string | null {
  const v = rawVal.trim();
  if (!v || v === 'none') return null;
  if (prop === 'rotate') {
    return `rotate(${v})`;
  }
  if (prop === 'translate') {
    const parts = splitCssArgs(v);
    if (parts.length === 1) return `translate(${parts[0]})`;
    if (parts.length >= 2) return `translate(${parts[0]}, ${parts[1]})`;
    return null;
  }
  if (prop === 'scale') {
    const parts = splitCssArgs(v);
    if (parts.length === 1) return `scale(${parts[0]})`;
    if (parts.length >= 2) return `scale(${parts[0]}, ${parts[1]})`;
    return null;
  }
  return null;
}

function downlevelCssForWebView(css: string, filename: string): string {
  const postcss = viteRequire('postcss');
  const lightningcss = twRequire('lightningcss');

  const root = postcss.parse(css);

  // 1. Unwrap @layer blocks in source order (properties -> theme -> base -> components -> utilities)
  root.walkAtRules('layer', (rule: any) => {
    if (!rule.nodes || rule.nodes.length === 0) {
      rule.remove();
      return;
    }
    // Inside `@layer properties`, unwrap the `@supports` guard so `--tw-*` defaults always apply on Chrome 95
    if (rule.params.trim() === 'properties') {
      rule.walkAtRules('supports', (sup: any) => {
        if (sup.nodes && sup.nodes.length > 0) {
          sup.replaceWith(sup.nodes);
        }
      });
    }
    rule.replaceWith(rule.nodes);
  });

  // 2. Prepend `vh` fallback before `dvh` / `svh` / `lvh` (Chrome 95 ignores dvh)
  root.walkDecls((decl: any) => {
    if (/\b\d+(?:\.\d+)?[dsl]vh\b/.test(decl.value)) {
      const fallback = decl.value.replace(/(\b\d+(?:\.\d+)?)[dsl]vh\b/g, '$1vh');
      if (fallback !== decl.value) {
        decl.cloneBefore({ value: fallback });
      }
    }
  });

  // 3. Add `@supports not (translate: 0)` transform fallbacks for standalone translate/rotate/scale
  const fallbackRules: Array<{ anchor: any; node: any }> = [];
  root.walkRules((rule: any) => {
    // Skip @keyframes stops
    if (rule.parent?.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;

    let hasTransform = false;
    const parts: string[] = [];
    rule.each((child: any) => {
      if (child.type !== 'decl') return;
      if (child.prop === 'transform') hasTransform = true;
      if (child.prop === 'translate' || child.prop === 'rotate' || child.prop === 'scale') {
        const fn = toTransformFn(child.prop, child.value);
        if (fn) parts.push(fn);
      }
    });

    if (!hasTransform && parts.length > 0) {
      const sup = postcss.atRule({ name: 'supports', params: 'not (translate: 0)' });
      const cloneRule = postcss.rule({ selector: rule.selector });
      cloneRule.append(postcss.decl({ prop: 'transform', value: parts.join(' ') }));
      sup.append(cloneRule);
      fallbackRules.push({ anchor: rule, node: sup });
    }
  });
  for (const item of fallbackRules) {
    item.anchor.after(item.node);
  }

  const intermediate = root.toString();

  // 4. Compile oklch/oklab colors, CSS nesting, and modern syntax down to Chrome 95 via LightningCSS
  const transformed = lightningcss.transform({
    filename,
    code: Buffer.from(intermediate, 'utf8'),
    minify: true,
    targets: {
      chrome: 95 << 16,
    },
  });

  return Buffer.from(transformed.code).toString('utf8');
}

export function webviewCompatPlugin(): Plugin {
  return {
    name: 'hermes-webview-compat',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'asset' && fileName.endsWith('.css')) {
          const raw = typeof chunk.source === 'string' ? chunk.source : Buffer.from(chunk.source).toString('utf8');
          chunk.source = downlevelCssForWebView(raw, fileName);
        }
      }
    },
  };
}
