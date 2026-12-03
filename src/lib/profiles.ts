import type { BotUiMeta, ProfileItem } from '@/types/gateway';
import { wsPool } from './ws';

export type BotShape =
  | 'sun'
  | 'circle'
  | 'blob'
  | 'squircle'
  | 'pill'
  | 'triangle'
  | 'hexagon'
  | 'cloud'
  | 'drop';

export const BOT_SHAPES: readonly BotShape[] = [
  'sun',
  'circle',
  'blob',
  'squircle',
  'pill',
  'triangle',
  'hexagon',
  'cloud',
  'drop',
];

/** Exact 12 curated hues from official Hermes Web (evenly spaced 30° hues). */
export const PROFILE_SWATCHES: readonly string[] = Array.from(
  { length: 12 },
  (_, index) => `hsl(${index * 30} 68% 58%)`,
);

export const REASONING_EFFORT_OPTIONS: ReadonlyArray<{ value: string; label: string; shortLabel: string }> = [
  { value: '', label: '默认（自动）', shortLabel: '自动' },
  { value: 'none', label: '关闭', shortLabel: '关闭' },
  { value: 'minimal', label: '极低 (minimal)', shortLabel: '极低' },
  { value: 'low', label: '低 (low)', shortLabel: '低' },
  { value: 'medium', label: '中 (medium)', shortLabel: '中' },
  { value: 'high', label: '高 (high)', shortLabel: '高' },
  { value: 'xhigh', label: '超高 (xhigh)', shortLabel: '超高' },
  { value: 'max', label: '最高 (max)', shortLabel: '最高' },
  { value: 'ultra', label: '极限 (ultra)', shortLabel: '极限' },
];

export function normalizeReasoningEffort(raw: unknown): string {
  if (raw === false) return 'none';
  if (typeof raw === 'object' && raw !== null && 'effort' in raw) {
    return normalizeReasoningEffort((raw as { effort?: unknown }).effort);
  }
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'auto' || s === 'default') return '';
  if (s === 'false' || s === 'disabled' || s === 'off') return 'none';
  return s;
}

export function formatReasoningLabel(raw: unknown, short = true): string {
  const norm = normalizeReasoningEffort(raw);
  const found = REASONING_EFFORT_OPTIONS.find((o) => o.value === norm);
  if (found) return short ? found.shortLabel : found.label;
  return norm || (short ? '自动' : '默认（自动）');
}

export function getBotMeta(profile?: ProfileItem | null): BotUiMeta | undefined {
  const raw = profile?.ui_meta?.['hermes-bots'];
  return raw && typeof raw === 'object' ? raw : undefined;
}

/**
 * Resolves the user-facing Bot display name matching official Hermes Web:
 * `ui_meta['hermes-bots'].title` -> `bot_title` -> `display_name` -> `Hermes` (for default) -> `name`.
 */
export function getProfileDisplayName(profile?: ProfileItem | null, fallbackName?: string): string {
  const meta = getBotMeta(profile);
  const title =
    (typeof meta?.title === 'string' && meta.title.trim()) ||
    (profile?.bot_title && profile.bot_title.trim()) ||
    (profile?.display_name && profile.display_name.trim()) ||
    (profile?.displayName && profile.displayName.trim()) ||
    (profile?.alias && profile.alias.trim()) ||
    (profile?.label && profile.label.trim()) ||
    (profile?.title && profile.title.trim());
  if (title) return title;
  const rawName = profile?.name || fallbackName || 'default';
  return rawName === 'default' ? 'Hermes' : rawName;
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** Deterministic avatar color matching official Hermes Web (`default` -> signature purple). */
export function defaultProfileColor(name: string): string {
  const key = (name || 'default').trim();
  if (!key || key === 'default' || key.toLowerCase() === 'hermes') {
    return '#8b5cf6';
  }
  const hue = hashString(key) % 360;
  return `hsl(${hue} 68% 58%)`;
}

export function resolveProfileColor(name: string, customColor?: string | null): string {
  if (customColor && customColor.trim()) return customColor.trim();
  return defaultProfileColor(name);
}

/** Maps official `profile.yaml` shape strings (including `blobatar:<seed>:<kind>`) to our 9 shapes. */
export function normalizeBotShape(rawShape: string | undefined | null, name: string): BotShape {
  const s = (rawShape || '').trim().toLowerCase();
  if (s) {
    if (s.includes(':sun') || s === 'sun' || s === 'gear' || s === 'star') return 'sun';
    if (s.includes(':organic') || s.includes(':blob') || s === 'blob' || s === 'organic') return 'blob';
    if (s.includes(':squircle') || s === 'squircle' || s === 'square') return 'squircle';
    if (s.includes(':pill') || s === 'pill' || s === 'capsule') return 'pill';
    if (s.includes(':triangle') || s === 'triangle') return 'triangle';
    if (s.includes(':hexagon') || s === 'hexagon' || s === 'hex') return 'hexagon';
    if (s.includes(':cloud') || s === 'cloud') return 'cloud';
    if (s.includes(':drop') || s === 'drop' || s === 'teardrop') return 'drop';
    if (s.includes(':circle') || s === 'circle' || s === 'round') return 'circle';
  }
  const key = (name || 'default').trim().toLowerCase();
  if (key === 'default' || key === 'hermes') return 'squircle';
  const fallbackPool: BotShape[] = ['circle', 'squircle', 'pill', 'triangle', 'hexagon', 'cloud', 'drop', 'blob', 'sun'];
  return fallbackPool[hashString(key) % fallbackPool.length];
}

// In-memory cache for uploaded photo avatars fetched via WS `profiles.get_asset`
const avatarAssetCache = new Map<string, string | null>();
const avatarAssetInflight = new Map<string, Promise<string | null>>();

export function getCachedAvatarAsset(name: string): string | null | undefined {
  return avatarAssetCache.get(name);
}

export function setCachedAvatarAsset(name: string, dataUrl: string | null) {
  avatarAssetCache.set(name, dataUrl);
}

export async function fetchProfileAvatarAsset(name: string): Promise<string | null> {
  if (avatarAssetCache.has(name)) return avatarAssetCache.get(name) ?? null;
  const existing = avatarAssetInflight.get(name);
  if (existing) return existing;

  const task = wsPool
    .call<{ found?: boolean; data?: string }>('profiles.get_asset', { name, asset: 'avatar' }, 'default')
    .then((res) => {
      const val = res?.found && typeof res.data === 'string' && res.data.startsWith('data:') ? res.data : null;
      avatarAssetCache.set(name, val);
      return val;
    })
    .catch(() => {
      avatarAssetCache.set(name, null);
      return null;
    })
    .finally(() => {
      avatarAssetInflight.delete(name);
    });

  avatarAssetInflight.set(name, task);
  return task;
}

/**
 * Persists Bot appearance & display title via official WS `profiles.configure` with CAS revision,
 * and uploads custom photo via `profiles.set_asset` when imageKind === 'photo'.
 */
export async function saveBotProfileAppearance(
  profileName: string,
  patch: {
    title?: string;
    shape?: BotShape;
    color?: string | null;
    image?: string | null;
    imageChanged?: boolean;
  },
): Promise<void> {
  // Read latest server ui_meta + revision first (official CAS pattern)
  let baseMeta: Record<string, unknown> = {};
  let expectedRev: number | null = null;
  try {
    const listed = await wsPool.call<{ profiles?: ProfileItem[] }>(
      'profiles.list',
      { include_sessions: false },
      'default',
    );
    const row = (Array.isArray(listed?.profiles) ? listed.profiles : []).find((p) => p?.name === profileName);
    if (row?.ui_meta?.['hermes-bots'] && typeof row.ui_meta['hermes-bots'] === 'object') {
      baseMeta = { ...row.ui_meta['hermes-bots'] };
    }
    if (row?.ui_meta_revisions && typeof row.ui_meta_revisions['hermes-bots'] === 'number') {
      expectedRev = Math.max(0, row.ui_meta_revisions['hermes-bots']);
    }
  } catch {
    // Proceed without CAS if profiles.list is unavailable
  }

  const nextMeta: Record<string, unknown> = { ...baseMeta, custom: true };
  if (patch.title !== undefined) {
    const trimmed = patch.title.trim();
    if (trimmed) nextMeta.title = trimmed;
    else delete nextMeta.title;
  }
  if (patch.shape !== undefined) {
    nextMeta.shape = patch.shape;
  }
  if (patch.color !== undefined) {
    if (patch.color) nextMeta.color = patch.color;
    else delete nextMeta.color;
  }
  if (patch.imageChanged) {
    nextMeta.imageKind = patch.image ? 'photo' : 'shape';
  }

  const params: Record<string, unknown> = {
    name: profileName,
    ui_meta: { 'hermes-bots': nextMeta },
  };
  if (expectedRev !== null) {
    params.ui_meta_expected_revisions = { 'hermes-bots': expectedRev };
  }

  await wsPool.call('profiles.configure', params, 'default');

  if (patch.imageChanged && patch.image && patch.image.startsWith('data:')) {
    await wsPool.call('profiles.set_asset', { name: profileName, asset: 'avatar', data: patch.image }, 'default');
    setCachedAvatarAsset(profileName, patch.image);
  } else if (patch.imageChanged && !patch.image) {
    setCachedAvatarAsset(profileName, null);
  }
}

/** Center-crops and scales any user-picked image to a crisp 256×256 PNG data URL. */
export async function normalizeAvatarImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) / 2;
      const sy = (img.height - side) / 2;
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      resolve(canvas.toDataURL('image/png', 0.92));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
