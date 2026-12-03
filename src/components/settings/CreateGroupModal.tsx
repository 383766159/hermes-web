import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { BotAvatar, RoomAvatar } from '@/components/ui/BotAvatar';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { getProfileDisplayName } from '@/lib/profiles';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

export function CreateGroupModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const setSidebarTab = useUiStore((s) => s.setSidebarTab);
  const { data: profiles = [] } = useProfiles();

  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const { data: caps } = useQuery({
    queryKey: ['group-capabilities'],
    queryFn: () => wsPool.getGroupCapabilities('default').catch(() => null),
    enabled: open,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!open) return;
    setName('');
    setSelected([]);
    setQuery('');
  }, [open]);

  const seatableSet = useMemo(() => {
    const list = caps?.seatable_profiles;
    return Array.isArray(list) && list.length > 0 ? new Set(list) : null;
  }, [caps]);

  const maxMembers = useMemo(() => {
    const raw = (caps as { max_members?: number } | null | undefined)?.max_members;
    return typeof raw === 'number' && raw >= 2 ? raw : 6;
  }, [caps]);

  const filteredProfiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) => {
      const display = getProfileDisplayName(p).toLowerCase();
      return (
        display.includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [profiles, query]);

  const toggleMember = (profName: string) => {
    setSelected((prev) => {
      if (prev.includes(profName)) return prev.filter((x) => x !== profName);
      if (prev.length >= maxMembers) {
        toast.info(`单个群聊最多支持 ${maxMembers} 位智能体`);
        return prev;
      }
      return [...prev, profName];
    });
  };

  const selectedProfiles = useMemo(
    () => selected.map((k) => profiles.find((p) => p.name === k)).filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [selected, profiles],
  );

  const autoSuggestedName = useMemo(() => {
    if (selectedProfiles.length === 0) return '';
    return selectedProfiles
      .slice(0, 3)
      .map((p) => getProfileDisplayName(p))
      .join('、');
  }, [selectedProfiles]);

  const handleCreate = async () => {
    if (selectedProfiles.length < 2) {
      toast.error('请至少选择 2 位智能体组建群聊');
      return;
    }
    const finalName = name.trim() || autoSuggestedName || '协作群聊';
    setCreating(true);
    try {
      const members = selectedProfiles.map((p) => {
        const rawHandle = (p.handle || p.name).replace(/^@+/, '').trim();
        const safeHandle =
          rawHandle && rawHandle.toLowerCase() !== 'all' && rawHandle.toLowerCase() !== 'everyone'
            ? rawHandle
            : p.name;
        return {
          profile: p.name,
          handle: safeHandle,
          display_name: getProfileDisplayName(p),
        };
      });
      const res = await wsPool.createGroup({ name: finalName, members }, 'default');
      const newRoomId = res?.room?.room_id || res?.room?.id || res?.room_id || res?.id;
      await queryClient.invalidateQueries({ queryKey: ['groups'] });
      setSidebarTab('groups');
      toast.success(`已创建群聊「${finalName}」`);
      onClose();
      if (newRoomId) {
        navigate(`/groups/${encodeURIComponent(newRoomId)}`);
      } else {
        navigate('/groups');
      }
    } catch (err) {
      toast.error(`创建群聊失败：${(err as Error).message}`);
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
      title="新建群聊"
      subtitle="拉入多位智能体在同一房间协同讨论，支持 @ 单独点名或 @everyone。"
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
            disabled={selectedProfiles.length < 2}
            onClick={() => void handleCreate()}
          >
            创建群聊{selectedProfiles.length > 0 ? `（${selectedProfiles.length} 人）` : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Live Clustered RoomAvatar Preview */}
        <div className="flex flex-col items-center gap-2 pt-1">
          <RoomAvatar
            members={selected.length > 0 ? selected : profiles.slice(0, 2).map((p) => p.name)}
            fallbackName={name.trim() || '新群聊'}
            size={56}
          />
          <div className="text-[11.5px] text-[var(--text-muted)]">
            {selectedProfiles.length === 0
              ? '请在下方勾选至少 2 位参与智能体'
              : selectedProfiles.length === 1
                ? '再选 1 位即可组建群聊'
                : `已选 ${selectedProfiles.length} 位成员：${selectedProfiles.map((p) => getProfileDisplayName(p)).join('、')}`}
          </div>
        </div>

        {/* Group Name */}
        <div className="space-y-1">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">群聊名称（留空自动按成员命名）</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={autoSuggestedName || '例如：前端与运维联调、新品上线作战群'}
            autoFocus
            className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        {/* Member Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              选择参与智能体（{selected.length}/{Math.min(profiles.length, maxMembers)}，限 2–{maxMembers} 人）
            </label>
            {profiles.length > 6 && (
              <div className="relative w-44">
                <Search className="w-3 h-3 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索智能体…"
                  className="w-full h-7 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] pl-7 pr-2 text-[11.5px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-0.5">
            {filteredProfiles.map((p) => {
              const picked = selected.includes(p.name);
              const atLimit = !picked && selected.length >= maxMembers;
              const disabled = (seatableSet !== null && !seatableSet.has(p.name)) || atLimit;
              const display = getProfileDisplayName(p);
              return (
                <button
                  key={p.name}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleMember(p.name)}
                  className={cn(
                    'hb-pet-target flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                    picked
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/50 shadow-2xs'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-panel)]/55 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]',
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BotAvatar name={p.name} profile={p} size={28} live />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">{display}</span>
                        <span className="text-[10.5px] font-mono-code text-[var(--text-muted)] shrink-0">
                          @{p.handle || p.name}
                        </span>
                      </div>
                      {p.description && (
                        <div className="truncate text-[10.5px] text-[var(--text-muted)]">{p.description}</div>
                      )}
                    </div>
                  </div>
                  <span
                    className={cn(
                      'inline-flex h-4.5 w-4.5 items-center justify-center rounded-full border shrink-0 transition-colors',
                      picked
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface)]',
                    )}
                  >
                    {picked && <Check className="w-2.5 h-2.5 stroke-[2.8]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
