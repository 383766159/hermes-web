import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Palette, Plus, Save, Trash2 } from 'lucide-react';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { useUiStore } from '@/stores/uiStore';
import { apiDel, apiGet, apiPostBlob, apiPut } from '@/lib/api';
import { getProfileDisplayName } from '@/lib/profiles';
import { queryClient } from '@/lib/queryClient';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { CreateBotModal } from '@/components/settings/CreateBotModal';
import { EditProfileModal } from '@/components/settings/EditProfileModal';
import { GlassCard } from '@/components/ui/GlassCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/EmptyState';
import type { ProfileItem } from '@/types/gateway';
import { toast } from 'sonner';

export function ProfilesSettingsPanel() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const { data: profiles = [], isLoading } = useProfiles();

  const [selected, setSelected] = useState<string>(activeProfile);
  useEffect(() => {
    setSelected(activeProfile);
  }, [activeProfile]);
  const [soulText, setSoulText] = useState('');
  const [soulDirty, setSoulDirty] = useState(false);
  const [savingSoul, setSavingSoul] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ProfileItem | null>(null);
  const [exporting, setExporting] = useState(false);

  const handleExportProfile = async (name: string) => {
    setExporting(true);
    try {
      const { blob, filename } = await apiPostBlob(`/api/profiles/${encodeURIComponent(name)}/export/download`, {});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || `hermes-profile-${name}.tar.gz`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`已导出档案备份：${a.download}`);
    } catch (err) {
      toast.error(`导出失败：${(err as Error).message}`);
    } finally {
      setExporting(false);
    }
  };

  const targetName = profiles.some((p) => p.name === selected) ? selected : profiles[0]?.name || 'default';
  const targetObj = profiles.find((p) => p.name === targetName);

  const { data: soulData, isLoading: soulLoading } = useQuery({
    queryKey: ['profile-soul', targetName],
    queryFn: () => apiGet<{ content?: string; soul?: string }>(`/api/profiles/${encodeURIComponent(targetName)}/soul`),
    enabled: Boolean(targetName),
  });

  useEffect(() => {
    if (soulData) {
      setSoulText(soulData.content ?? soulData.soul ?? '');
      setSoulDirty(false);
    }
  }, [soulData, targetName]);

  const handleSaveSoul = async () => {
    setSavingSoul(true);
    try {
      await apiPut(`/api/profiles/${encodeURIComponent(targetName)}/soul`, { content: soulText });
      setSoulDirty(false);
      toast.success(`已保存 ${targetName} 的 SOUL.md`);
    } catch (err) {
      toast.error(`保存失败：${(err as Error).message}`);
    } finally {
      setSavingSoul(false);
    }
  };

  const handleDeleteProfile = async (name: string) => {
    if (name === 'default') return;
    if (!window.confirm(`确认删除智能体档案「${name}」？`)) return;
    try {
      await apiDel(`/api/profiles/${encodeURIComponent(name)}`);
      await queryClient.invalidateQueries({ queryKey: ['profiles'] });
      if (activeProfile === name) setActiveProfile('default');
      setSelected('default');
      toast.success(`已删除档案 @${name}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">智能体档案 (Profiles & SOUL)</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            创建、切换不同角色的智能体，并直接编辑各自的 SOUL.md 人设指令
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="w-3.5 h-3.5" /> 新建智能体
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-44 w-full" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Roster */}
          <div className="lg:col-span-5 space-y-2">
            {profiles.map((p) => {
              const isSel = p.name === targetName;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => setSelected(p.name)}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    isSel
                      ? 'bg-[var(--bg-active)] border-[var(--text-primary)]'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BotAvatar name={p.name} profile={p} size={28} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{getProfileDisplayName(p)}</div>
                      <div className="text-[11px] font-mono-code text-[var(--text-muted)] truncate">
                        @{p.name}{p.description ? ` · ${p.description}` : ''}
                      </div>
                    </div>
                  </div>
                  {p.name === activeProfile && <Badge tone="ok">当前</Badge>}
                </button>
              );
            })}
          </div>

          {/* SOUL Editor */}
          <GlassCard className="lg:col-span-7 flex flex-col space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <BotAvatar name={targetName} profile={targetObj} size={26} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{getProfileDisplayName(targetObj, targetName)}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">SOUL.md 人设与系统提示词</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <Button
                  variant="secondary"
                  size="xs"
                  loading={exporting}
                  onClick={() => void handleExportProfile(targetName)}
                  title="Hermes 1.0.0 一键打包导出该智能体的配置、记忆与技能档案 (.tar.gz)"
                >
                  <Download className="w-3 h-3" /> 导出备份
                </Button>
                {targetObj && (
                  <Button variant="secondary" size="xs" onClick={() => setEditingProfile(targetObj)}>
                    <Palette className="w-3 h-3" /> 外观与职责
                  </Button>
                )}
                {targetName !== activeProfile && (
                  <Button variant="secondary" size="xs" onClick={() => { setActiveProfile(targetName); toast.success(`已切换到 ${getProfileDisplayName(targetObj, targetName)}`); }}>
                    设为当前
                  </Button>
                )}
                {targetName !== 'default' && (
                  <Button variant="ghost" size="icon" onClick={() => void handleDeleteProfile(targetName)} className="hover:text-[var(--err)]">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {soulLoading ? (
              <Skeleton className="h-60 w-full" />
            ) : (
              <textarea
                value={soulText}
                onChange={(e) => {
                  setSoulText(e.target.value);
                  setSoulDirty(true);
                }}
                rows={13}
                placeholder="在此编写该智能体的身份、职责、语气和边界（Markdown 格式）…"
                className="w-full rounded-xl bg-[var(--code-bg)] border border-[var(--border-subtle)] p-3.5 text-xs leading-relaxed focus:outline-none focus:border-[var(--border-strong)]"
              />
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-[var(--text-muted)]">{soulDirty ? '有未保存的更改' : '已同步'}</span>
              <Button variant="primary" size="sm" loading={savingSoul} disabled={!soulDirty} onClick={() => void handleSaveSoul()}>
                <Save className="w-3.5 h-3.5" /> 保存 SOUL.md
              </Button>
            </div>
          </GlassCard>
        </div>
      )}

      <CreateBotModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(slug) => setSelected(slug)}
      />
      <EditProfileModal
        profile={editingProfile}
        open={Boolean(editingProfile)}
        onClose={() => setEditingProfile(null)}
      />
    </div>
  );
}
