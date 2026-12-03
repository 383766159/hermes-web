import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, ChevronRight, ImagePlus, Sparkles, Upload, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { BotAvatar, BotShapeSvg } from '@/components/ui/BotAvatar';
import {
  BOT_SHAPES,
  PROFILE_SWATCHES,
  fetchProfileAvatarAsset,
  getBotMeta,
  getProfileDisplayName,
  normalizeAvatarImageFile,
  normalizeBotShape,
  resolveProfileColor,
  saveBotProfileAppearance,
  type BotShape,
} from '@/lib/profiles';
import { apiGet, apiPost, apiPut } from '@/lib/api';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { useUiStore } from '@/stores/uiStore';
import type { ProfileItem } from '@/types/gateway';
import { cn } from '@/lib/cn';

type AvatarTab = 'bot' | 'generate' | 'upload';

export function EditProfileModal({
  profile,
  open,
  onClose,
}: {
  profile: ProfileItem | null;
  open: boolean;
  onClose: () => void;
}) {
  const openSettings = useUiStore((s) => s.openSettings);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);

  const meta = getBotMeta(profile);
  const profileName = profile?.name ?? '';

  const [avatarTab, setAvatarTab] = useState<AvatarTab>('bot');
  const [shape, setShape] = useState<BotShape>('squircle');
  const [color, setColor] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [initialImage, setInitialImage] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [soulText, setSoulText] = useState('');
  const [soulDirty, setSoulDirty] = useState(false);

  const [genPrompt, setGenPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [autoDescribing, setAutoDescribing] = useState(false);
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: soulData } = useQuery({
    queryKey: ['profile-soul', profileName],
    queryFn: () => apiGet<{ content?: string; soul?: string }>(`/api/profiles/${encodeURIComponent(profileName)}/soul`),
    enabled: open && advancedOpen && Boolean(profileName),
  });

  useEffect(() => {
    if (!open || !profile) return;
    const m = getBotMeta(profile);
    setAvatarTab('bot');
    setShape(normalizeBotShape(m?.shape, profile.name));
    setColor(typeof m?.color === 'string' && m.color.trim() ? m.color.trim() : null);
    setTitle(m?.title || profile.bot_title || profile.display_name || (profile.name === 'default' ? 'Hermes' : ''));
    setDescription(profile.description || '');
    setAdvancedOpen(false);
    setSoulDirty(false);
    setGenPrompt('');
    setImage(null);
    setInitialImage(null);

    if (m?.imageKind === 'photo') {
      let alive = true;
      void fetchProfileAvatarAsset(profile.name).then((url) => {
        if (alive) {
          setImage(url);
          setInitialImage(url);
        }
      });
      return () => {
        alive = false;
      };
    }
  }, [open, profile]);

  useEffect(() => {
    if (soulData && !soulDirty) {
      setSoulText(soulData.content ?? soulData.soul ?? '');
    }
  }, [soulData, soulDirty]);

  if (!profile) return null;

  const currentDisplay = getProfileDisplayName(profile);
  const previewFill = resolveProfileColor(profile.name, color);

  const handleUploadPick = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error('图片不能超过 10MB');
      return;
    }
    try {
      const normalized = await normalizeAvatarImageFile(file);
      setImage(normalized);
      toast.success('已载入头像图片，点击保存生效');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleGenerateAvatar = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      const baseDesc = genPrompt.trim() || `${title || currentDisplay} — ${description || profile.name}`;
      const res = await wsPool.call<{ success?: boolean; image_data?: string; image?: string; error?: string }>(
        'image.generate',
        {
          prompt: `${baseDesc}. Avatar for an AI agent: centered, bold flat vector style, solid color background, no text.`,
          aspect_ratio: 'square',
        },
        profile.name,
      );
      const raw = res?.image_data || res?.image;
      if (!res?.success || !raw) {
        throw new Error(res?.error || '当前网关未配置生图模型');
      }
      const url = raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`;
      setImage(url);
      toast.success('已生成头像预览，点击保存生效');
    } catch (err) {
      toast.error(`生成头像失败：${(err as Error).message}`);
    } finally {
      setGenerating(false);
    }
  };

  const handleAutoDescribe = async () => {
    if (autoDescribing) return;
    setAutoDescribing(true);
    try {
      const res = await apiPost<{ ok?: boolean; description?: string; reason?: string }>(
        `/api/profiles/${encodeURIComponent(profile.name)}/describe-auto`,
        { overwrite: true },
      );
      if (res?.ok && res.description) {
        setDescription(res.description);
        toast.success('已自动生成职责描述');
      } else {
        toast.error(res?.reason || '未能生成描述');
      }
    } catch (err) {
      toast.error(`生成失败：${(err as Error).message}`);
    } finally {
      setAutoDescribing(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const openShape = normalizeBotShape(meta?.shape, profile.name);
      const openColor = typeof meta?.color === 'string' && meta.color.trim() ? meta.color.trim() : null;
      const openTitle = meta?.title || profile.bot_title || profile.display_name || (profile.name === 'default' ? 'Hermes' : '');

      const shapeChanged = shape !== openShape;
      const colorChanged = color !== openColor;
      const imageChanged = image !== initialImage;
      const titleChanged = title.trim() !== openTitle.trim();

      if (shapeChanged || colorChanged || imageChanged || titleChanged) {
        await saveBotProfileAppearance(profile.name, {
          ...(titleChanged ? { title: title.trim() } : {}),
          ...(shapeChanged ? { shape } : {}),
          ...(colorChanged ? { color } : {}),
          ...(imageChanged ? { image, imageChanged: true } : {}),
        });
      }

      if (description.trim() !== (profile.description || '').trim()) {
        await apiPut(`/api/profiles/${encodeURIComponent(profile.name)}/description`, {
          description: description.trim(),
        });
      }

      if (advancedOpen && soulDirty) {
        await apiPut(`/api/profiles/${encodeURIComponent(profile.name)}/soul`, {
          content: soulText,
        });
      }

      await queryClient.invalidateQueries({ queryKey: ['profiles'] });
      toast.success(`已保存「${title.trim() || currentDisplay}」的配置档案`);
      onClose();
    } catch (err) {
      toast.error(`保存失败：${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="编辑配置档案"
      subtitle={`${currentDisplay}（${profile.name}）的外观和职责。`}
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={saving} onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" size="sm" loading={saving} onClick={() => void handleSave()}>
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Live Centered Large Bot Preview (matching official Web dialog!) */}
        <div className="flex flex-col items-center gap-3.5 pt-1">
          <BotAvatar
            name={profile.name}
            shape={shape}
            color={color}
            image={image}
            size={68}
          />

          {/* Mode Tabs: 机器人 | 生成 | 上传 */}
          <div className="inline-flex items-center rounded-xl bg-[var(--bg-surface-2)] p-0.5 border border-[var(--border-subtle)]">
            {(
              [
                { id: 'bot', label: '机器人' },
                { id: 'generate', label: '生成' },
                { id: 'upload', label: '上传' },
              ] as Array<{ id: AvatarTab; label: string }>
            ).map((t) => {
              const active = avatarTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAvatarTab(t.id)}
                  className={cn(
                    'rounded-[10px] px-3.5 py-1 text-xs font-medium transition-all cursor-pointer',
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Tab: 机器人 (9 shapes + 12 color swatches + 匹配名称) */}
          {avatarTab === 'bot' && (
            <div className="w-full max-w-[260px] space-y-4 pt-1">
              <div className="grid grid-cols-4 gap-2 place-items-center">
                {BOT_SHAPES.map((s) => {
                  const selected = !image && shape === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setImage(null);
                        setShape(s);
                      }}
                      title={s}
                      className={cn(
                        'flex h-12 w-12 items-center justify-center rounded-xl border transition-all cursor-pointer',
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]/20'
                          : 'border-transparent hover:bg-[var(--bg-hover)]',
                      )}
                    >
                      <BotShapeSvg shape={s} fill={previewFill} size={28} />
                    </button>
                  );
                })}
              </div>

              {/* 12 Curated Color Swatches */}
              <div className="flex flex-col items-center gap-2.5">
                <div className="grid grid-cols-6 gap-2.5">
                  {PROFILE_SWATCHES.map((swatch) => {
                    const active = color === swatch;
                    return (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setColor(swatch)}
                        aria-label={`选择颜色 ${swatch}`}
                        style={{ backgroundColor: swatch }}
                        className={cn(
                          'h-6 w-6 rounded-full transition-transform hover:scale-110 cursor-pointer',
                          active && 'ring-2 ring-offset-2 ring-[var(--text-primary)] ring-offset-[var(--bg-surface)] scale-110',
                        )}
                      />
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setColor(null)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-colors cursor-pointer',
                    color === null
                      ? 'text-[var(--text-primary)] font-medium bg-[var(--bg-active)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]',
                  )}
                >
                  <Ban className="w-3 h-3" />
                  <span>匹配名称</span>
                </button>
              </div>
            </div>
          )}

          {/* Tab: 生成 (AI Avatar Generation) */}
          {avatarTab === 'generate' && (
            <div className="w-full max-w-sm space-y-2.5 pt-1">
              <textarea
                rows={2}
                value={genPrompt}
                onChange={(e) => setGenPrompt(e.target.value)}
                placeholder="描述想要的头像风格（留空则根据名称和职责自动生成）…"
                className="w-full rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
              />
              <Button
                variant="secondary"
                size="sm"
                loading={generating}
                onClick={() => void handleGenerateAvatar()}
                className="w-full justify-center"
              >
                <Sparkles className="w-3.5 h-3.5" /> AI 生成头像
              </Button>
            </div>
          )}

          {/* Tab: 上传 */}
          {avatarTab === 'upload' && (
            <div className="w-full max-w-sm space-y-2 pt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadPick(file);
                  e.target.value = '';
                }}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="w-full justify-center"
              >
                <Upload className="w-3.5 h-3.5" /> 选择本地图片
              </Button>
              {image && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setImage(null)}
                  className="w-full justify-center text-[var(--text-muted)]"
                >
                  <ImagePlus className="w-3.5 h-3.5" /> 恢复为机器人图标
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Display Name */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">显示名称</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={profile.name === 'default' ? 'Hermes' : profile.name}
            className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        {/* Role & Description */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">职责与简介</label>
            <button
              type="button"
              disabled={autoDescribing}
              onClick={() => void handleAutoDescribe()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-40"
            >
              <Wand2 className="w-3 h-3" />
              <span>{autoDescribing ? '生成中…' : 'AI 自动生成'}</span>
            </button>
          </div>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="简述该智能体负责的领域或专长（用于任务路由与团队识别）…"
            className="w-full rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
          />
        </div>

        {/* Collapsible Advanced Config (SOUL.md & Model shortcut) */}
        <div className="pt-1 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <ChevronRight className={cn('w-3.5 h-3.5 transition-transform', advancedOpen && 'rotate-90')} />
            <span>高级配置（SOUL.md 人设与模型）</span>
          </button>

          {advancedOpen && (
            <div className="mt-3 space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)]">
                  当前模型：<span className="font-medium text-[var(--text-primary)]">{profile.model || '跟随默认'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveProfile(profile.name);
                    onClose();
                    openSettings('model-main');
                  }}
                  className="text-[var(--accent)] hover:underline cursor-pointer"
                >
                  配置主模型与推理 →
                </button>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">SOUL.md 人设提示词</label>
                  {soulDirty && <span className="text-[11px] text-[var(--warn)]">未保存修改</span>}
                </div>
                <textarea
                  rows={6}
                  value={soulText}
                  onChange={(e) => {
                    setSoulText(e.target.value);
                    setSoulDirty(true);
                  }}
                  placeholder="# SOUL.md — 定义该智能体的角色、风格与边界…"
                  className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] resize-y"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
