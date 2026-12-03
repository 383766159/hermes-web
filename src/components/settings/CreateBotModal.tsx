import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { BotAvatar, BotShapeSvg } from '@/components/ui/BotAvatar';
import {
  BOT_SHAPES,
  PROFILE_SWATCHES,
  resolveProfileColor,
  saveBotProfileAppearance,
  type BotShape,
} from '@/lib/profiles';
import { apiPost, apiPut } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

function slugifyHandle(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function CreateBotModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (slug: string) => void;
}) {
  const navigate = useNavigate();
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const setSidebarTab = useUiStore((s) => s.setSidebarTab);

  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [shape, setShape] = useState<BotShape>('squircle');
  const [color, setColor] = useState<string | null>(null);
  const [soulOpen, setSoulOpen] = useState(false);
  const [soulText, setSoulText] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDisplayName('');
    setSlug('');
    setSlugTouched(false);
    setDescription('');
    setShape('squircle');
    setColor(null);
    setSoulOpen(false);
    setSoulText('');
  }, [open]);

  const cleanSlug = slugifyHandle(slug);
  const previewSeed = cleanSlug || displayName.trim() || 'new-bot';
  const previewFill = resolveProfileColor(previewSeed, color);

  const handleDisplayNameChange = (val: string) => {
    setDisplayName(val);
    if (!slugTouched) {
      const asciiSlug = slugifyHandle(val);
      if (asciiSlug) setSlug(asciiSlug);
    }
  };

  const handleCreate = async () => {
    if (!cleanSlug) {
      toast.error('请填写有效的英文/数字标识（例如 researcher、writer）');
      return;
    }
    if (cleanSlug === 'default') {
      toast.error('default 为系统默认档案标识，请换一个名称');
      return;
    }
    setCreating(true);
    try {
      await apiPost('/api/profiles', {
        name: cleanSlug,
        description: description.trim() || undefined,
      });

      const title = displayName.trim();
      if (title || shape !== 'squircle' || color !== null) {
        await saveBotProfileAppearance(cleanSlug, {
          ...(title ? { title } : {}),
          shape,
          color,
        }).catch(() => undefined);
      }

      const PROGRESS_SYNC_RULE =
        '\n\n## 阶段进度同步（调用工具必选）\n\n只要你需要调用工具（排查、查文件、跑命令、查网页或改代码），**严禁静默调用工具**：\n- **每一轮发起工具调用时（与 tool_calls 同行）**，都必须先直接输出 **1 句简短中文（15～40 字）**，告知用户“已确认的发现”与“下一步要查/做什么”（例如：`先看本机 uptime 和内存占用。`、`内存正常，继续检查磁盘空间。`）。\n- 这句进度说明必须作为**普通可见 assistant 文本**与工具调用一起输出，绝不要只写在内部思考（reasoning）里，也不要以“步骤简单”为由跳过。\n- 保持干练直白：不客套、不复述原始命令，全部完成后正常输出完整结论。\n';
      const baseSoul = soulText.trim();
      const finalSoul = baseSoul
        ? baseSoul.includes('阶段进度同步')
          ? baseSoul
          : `${baseSoul}${PROGRESS_SYNC_RULE}`
        : `# 角色设定\n你是「${title || cleanSlug}」智能体。${description.trim() ? `\n\n职责：${description.trim()}` : ''}${PROGRESS_SYNC_RULE}`;

      await apiPut(`/api/profiles/${encodeURIComponent(cleanSlug)}/soul`, {
        content: finalSoul,
      }).catch(() => undefined);

      await queryClient.invalidateQueries({ queryKey: ['profiles'] });
      setActiveProfile(cleanSlug);
      setSidebarTab('agents');
      toast.success(`已创建智能体「${title || cleanSlug}」(@${cleanSlug})`);
      onClose();
      if (onCreated) {
        onCreated(cleanSlug);
      } else {
        navigate('/chat', { state: { isNew: true } });
      }
    } catch (err) {
      toast.error(`创建智能体失败：${(err as Error).message}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!creating) onClose();
      }}
      title="新建智能体"
      subtitle="创建拥有独立工作区、人设与模型配置的专属机器人。"
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={creating} onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={creating}
            disabled={!cleanSlug}
            onClick={() => void handleCreate()}
          >
            创建并开始对话
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Live Avatar & Shape/Color Picker */}
        <div className="flex flex-col items-center gap-3 pt-1">
          <BotAvatar name={previewSeed} shape={shape} color={color} size={64} live gaze pettable />

          <div className="w-full space-y-3">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {BOT_SHAPES.map((s) => {
                const selected = shape === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setShape(s)}
                    title={s}
                    className={cn(
                      'flex h-9 w-9 items-center justify-center rounded-xl border transition-all cursor-pointer',
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]/20'
                        : 'border-transparent hover:bg-[var(--bg-hover)]',
                    )}
                  >
                    <BotShapeSvg shape={s} fill={previewFill} size={22} />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-center gap-1.5 flex-wrap">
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
                      'h-5 w-5 rounded-full transition-transform hover:scale-110 cursor-pointer',
                      active && 'ring-2 ring-offset-2 ring-[var(--text-primary)] ring-offset-[var(--bg-surface)] scale-110',
                    )}
                  />
                );
              })}
              <button
                type="button"
                onClick={() => setColor(null)}
                title="按名称自动配色"
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] transition-colors cursor-pointer',
                  color === null
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                <Ban className="w-2.5 h-2.5" /> 自动
              </button>
            </div>
          </div>
        </div>

        {/* Display Name + English Handle */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">显示名称（支持中文）</label>
            <input
              value={displayName}
              onChange={(e) => handleDisplayNameChange(e.target.value)}
              placeholder="例如：文案策划、数据分析"
              autoFocus
              className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              英文标识 <span className="text-[var(--text-muted)] font-normal">(用于 @ 提及与目录)</span>
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono-code text-[var(--text-muted)]">
                @
              </span>
              <input
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                placeholder="copywriter"
                className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] pl-7 pr-3 text-sm font-mono-code text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>
        </div>

        {/* Role Description */}
        <div className="space-y-1">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">职责与简介（可选）</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="简要描述这个机器人负责什么工作，方便群聊协作与团队识别…"
            className="w-full rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
          />
        </div>

        {/* Optional Collapsible SOUL.md */}
        <div className="pt-1 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setSoulOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <ChevronRight className={cn('w-3.5 h-3.5 transition-transform', soulOpen && 'rotate-90')} />
            <span>高级：设置初始 SOUL.md 人设提示词（可选）</span>
          </button>
          {soulOpen && (
            <textarea
              rows={4}
              value={soulText}
              onChange={(e) => setSoulText(e.target.value)}
              placeholder="# 角色设定&#10;你是一名专注于…的助手，风格简洁直接…"
              className="mt-2.5 w-full rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-y"
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
