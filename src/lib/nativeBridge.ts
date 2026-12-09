/**
 * Native Android shell bridge (`window.HermesAndroid`).
 *
 * When running inside the derived Android APK (served from the embedded local proxy),
 * this module provides typed wrappers for:
 * - Dynamic Android status/navigation bar theming
 * - Saving downloaded files/images directly to Android Downloads/Hermes
 * - Native Android notifications (reply completed / approval needed)
 * - Tactile haptic feedback
 * - Android system Back button / gesture delegation
 * - App foreground resume & safe-area inset notifications
 *
 * All functions gracefully no-op on desktop Web so browser builds stay 100% unaffected.
 */

export interface HermesAndroidBridge {
  isNative?: () => boolean;
  getAppVersion?: () => string;
  setSystemBars?: (isDark: boolean, topColorHex: string, bottomColorHex: string) => void;
  saveFileBase64?: (base64: string, filename: string, mimeType: string) => string;
  showNotification?: (title: string, body: string, sessionId: string) => void;
  haptic?: (kind: string) => void;
  openExternalUrl?: (url: string) => void;
  copyText?: (text: string) => void;
}

declare global {
  interface Window {
    HermesAndroid?: HermesAndroidBridge;
    __HERMES_NATIVE_ANDROID__?: boolean;
    __hermesAndroidBack?: () => boolean;
    __hermesOpenSession?: (sessionId: string) => void;
  }
}

export function isNativeAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.__HERMES_NATIVE_ANDROID__ || window.HermesAndroid?.isNative?.());
}

/**
 * Mark `<html>` with `is-android` immediately when running inside the Android shell
 * so performance & mobile-scale CSS rules apply from the very first paint.
 */
export function initNativeAndroidDocumentClass(): void {
  if (typeof document === 'undefined') return;
  if (isNativeAndroid()) {
    document.documentElement.classList.add('is-android');
  }
}

export async function copyTextReliable(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below (older WebView / non-HTTPS context)
  }
  if (isNativeAndroid() && window.HermesAndroid?.copyText) {
    try {
      window.HermesAndroid.copyText(text);
      return true;
    } catch {
      // ignore
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function getNativeAppVersion(): string | null {
  if (!isNativeAndroid()) return null;
  try {
    return window.HermesAndroid?.getAppVersion?.() ?? null;
  } catch {
    return null;
  }
}

/** Resolve computed CSS variable hex/rgb to a #RRGGBB color string for Android system bars. */
function cssVarToHex(varName: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback;
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    if (!raw) return fallback;
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
    if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
      return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
    }
    const m = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) {
      const hex = [m[1], m[2], m[3]]
        .map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
        .join('');
      return `#${hex}`;
    }
  } catch {
    // ignore
  }
  return fallback;
}

export function syncNativeSystemBars(isDark: boolean): void {
  if (!isNativeAndroid()) return;
  try {
    const bg = cssVarToHex('--bg-canvas', isDark ? '#121214' : '#ffffff');
    window.HermesAndroid?.setSystemBars?.(isDark, bg, bg);
  } catch {
    // ignore
  }
}

export function triggerNativeHaptic(kind: 'light' | 'medium' | 'success' | 'warning' = 'light'): void {
  if (!isNativeAndroid()) return;
  try {
    window.HermesAndroid?.haptic?.(kind);
  } catch {
    // ignore
  }
}

export function sendNativeNotification(title: string, body: string, sessionId = ''): boolean {
  if (!isNativeAndroid() || !window.HermesAndroid?.showNotification) return false;
  try {
    window.HermesAndroid.showNotification(title, body, sessionId);
    return true;
  } catch {
    return false;
  }
}

export async function saveBlobToNativeAndroid(
  blob: Blob,
  filename: string,
  mimeType?: string,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (!isNativeAndroid() || !window.HermesAndroid?.saveFileBase64) {
    return { ok: false, error: 'not_native' };
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件数据失败'));
    reader.readAsDataURL(blob);
  });
  const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
  const mime = mimeType || blob.type || 'application/octet-stream';
  try {
    const raw = window.HermesAndroid.saveFileBase64(base64, filename, mime);
    const parsed = JSON.parse(raw) as { ok?: boolean; path?: string; error?: string };
    return { ok: Boolean(parsed.ok), path: parsed.path, error: parsed.error };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export function saveDataUrlToNativeAndroid(
  dataUrl: string,
  filename: string,
  fallbackMime = 'application/octet-stream',
): { ok: boolean; path?: string; error?: string } {
  if (!isNativeAndroid() || !window.HermesAndroid?.saveFileBase64) {
    return { ok: false, error: 'not_native' };
  }
  const mimeMatch = /^data:([^;,]+)/.exec(dataUrl);
  const mime = mimeMatch?.[1] || fallbackMime;
  const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
  try {
    const raw = window.HermesAndroid.saveFileBase64(base64, filename, mime);
    const parsed = JSON.parse(raw) as { ok?: boolean; path?: string; error?: string };
    return { ok: Boolean(parsed.ok), path: parsed.path, error: parsed.error };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

type BackHandler = () => boolean;
const backHandlers: BackHandler[] = [];

/**
 * Register a prioritized Android system back handler.
 * Handlers run in LIFO order; returning `true` consumes the back event.
 */
export function registerAndroidBackHandler(handler: BackHandler): () => void {
  backHandlers.push(handler);
  return () => {
    const idx = backHandlers.lastIndexOf(handler);
    if (idx !== -1) backHandlers.splice(idx, 1);
  };
}

if (typeof window !== 'undefined') {
  window.__hermesAndroidBack = () => {
    for (let i = backHandlers.length - 1; i >= 0; i -= 1) {
      try {
        if (backHandlers[i]()) return true;
      } catch {
        // ignore handler error
      }
    }
    return false;
  };
}
