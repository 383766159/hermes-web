import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Archive,
  Copy,
  Cpu,
  Download,
  FilePenLine,
  Hash,
  History,
  MessageSquare,
  MessagesSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { ContextMenu, type ContextMenuEntry } from '@/components/ui/ContextMenu';
import { EditProfileModal } from '@/components/settings/EditProfileModal';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/EmptyState';
import { BotAvatar } from '@/components/ui/BotAvatar';
import { useSessions } from '@/hooks/useGatewayQueries';
import { useUiStore } from '@/stores/uiStore';
import { apiDel, apiGet, withProfile } from '@/lib/api';
import { wsPool } from '@/lib/ws';
import { queryClient } from '@/lib/queryClient';
import { formatRelativeTime } from '@/lib/format';
import { getProfileDisplayName } from '@/lib/profiles';
import { copyTextReliable, isNativeAndroid, saveBlobToNativeAndroid } from '@/lib/nativeBridge';
import type { GroupRoomSummary, ProfileItem, SessionSummary } from '@/types/gateway';

export type SidebarContextTarget =
  | { kind: 'agent'; profile: ProfileItem; latestSessionId?: string }
  | { kind: 'session'; session: SessionSummary }
  | { kind: 'group'; room: GroupRoomSummary };

export interface SidebarContextState {
  x: number;
  y: number;
  isTouch?: boolean;
  target: SidebarContextTarget;
}

interface SidebarContextMenusProps {
  menu: SidebarContextState | null;
  currentChatId?: string;
  onCloseMenu: () => void;
  onCloseMobileSidebar?: () => void;
}

function getProfileLabel(p: ProfileItem): string {
  return getProfileDisplayName(p);
}

export function SidebarContextMenus({
  menu,
  currentChatId,
  onCloseMenu,
  onCloseMobileSidebar,
}: SidebarContextMenusProps) {
  const navigate = useNavigate();
  const activeProfile = useUiStore((s) => s.activeProfile);
  const setActiveProfile = useUiStore((s) => s.setActiveProfile);
  const openSettings = useUiStore((s) => s.openSettings);

  // "编辑配置档案" official-style avatar/title/description modal
  const [editingProfile, setEditingProfile] = useState<ProfileItem | null>(null);

  // "选择对话…" picker modal for a specific Bot/Profile
  const [pickerProfile, setPickerProfile] = useState<ProfileItem | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');

  // "重命名会话" modal
  const [renamingSession, setRenamingSession] = useState<SessionSummary | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);

  const { data: pickerSessions = [], isLoading: pickerLoading } = useSessions(
    pickerProfile?.name ?? activeProfile,
    { limit: 60 },
  );

  const filteredPickerSessions = useMemo(() => {
    if (!pickerProfile) return [];
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return pickerSessions;
    return pickerSessions.filter(
      (s) =>
        (s.title || '').toLowerCase().includes(q) ||
        (s.preview || '').toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q),
    );
  }, [pickerProfile, pickerSessions, pickerSearch]);

  const copyText = (text: string, label: string) => {
    void copyTextReliable(text).then((ok) => {
      if (ok) toast.success(`已复制${label}`);
      else toast.error('复制失败');
    });
  };

  // Session actions
  const handlePinToggle = async (s: SessionSummary) => {
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      await wsPool.mutateSession(s.id, 'pin', { pinned: !s.pinned }, prof);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success(s.pinned ? '已取消置顶' : '已置顶会话');
    } catch (err) {
      toast.error(`操作失败：${(err as Error).message}`);
    }
  };

  const handleArchiveSession = async (s: SessionSummary) => {
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      await wsPool.mutateSession(s.id, 'archive', { archived: !s.archived }, prof);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      if (currentChatId === s.id) navigate('/chat');
      toast.success(s.archived ? '已恢复会话' : '已归档会话');
    } catch (err) {
      toast.error(`归档失败：${(err as Error).message}`);
    }
  };

  const handleExportSession = async (s: SessionSummary) => {
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      const data = await apiGet<unknown>(withProfile(`/api/sessions/${encodeURIComponent(s.id)}/export`, prof));
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const filename = `hermes-session-${s.id}.json`;
      if (isNativeAndroid()) {
        const saved = await saveBlobToNativeAndroid(blob, filename, 'application/json');
        if (saved.ok) {
          toast.success(`已保存至下载目录：${saved.path || filename}`);
          return;
        }
        throw new Error(saved.error || '保存失败');
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('已导出 JSON');
    } catch (err) {
      toast.error(`导出失败：${(err as Error).message}`);
    }
  };

  const handleDeleteSession = async (s: SessionSummary) => {
    const title = s.title || s.preview || s.id;
    if (!window.confirm(`确认永久删除会话「${title}」？此操作不可撤销。`)) return;
    try {
      const prof = s.profile_name || s.profile || activeProfile;
      await wsPool.deleteSession(s.id, prof);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      if (currentChatId === s.id) navigate('/chat');
      toast.success('已删除会话');
    } catch (err) {
      toast.error(`删除失败：${(err as Error).message}`);
    }
  };

  const handleSaveRename = async () => {
    if (!renamingSession || !renameDraft.trim()) return;
    setRenamingBusy(true);
    try {
      const prof = renamingSession.profile_name || renamingSession.profile || activeProfile;
      await wsPool.mutateSession(renamingSession.id, 'rename', { title: renameDraft.trim() }, prof);
      setRenamingSession(null);
      toast.success('重命名成功');
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (err) {
      toast.error(`重命名失败：${(err as Error).message}`);
    } finally {
      setRenamingBusy(false);
    }
  };

  // Profile actions
  const handleDeleteProfile = async (p: ProfileItem) => {
    if (p.name === 'default') return;
    const label = getProfileLabel(p);
    if (!window.confirm(`确认删除智能体档案「${label} (@${p.name})」？`)) return;
    try {
      await apiDel(`/api/profiles/${encodeURIComponent(p.name)}`);
      await queryClient.invalidateQueries({ queryKey: ['profiles'] });
      if (activeProfile === p.name) setActiveProfile('default');
      toast.success(`已删除档案 @${p.name}`);
    } catch (err) {
      toast.error(`删除失败：${(err as Error).message}`);
    }
  };

  // Group actions
  const handleStopGroup = async (roomId: string) => {
    try {
      await wsPool.stopGroup(roomId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['group-state', roomId] }),
        queryClient.invalidateQueries({ queryKey: ['group-log', roomId] }),
      ]);
      toast.info('已发送停止指令');
    } catch (err) {
      toast.error(`停止失败：${(err as Error).message}`);
    }
  };

  // Build context menu entries dynamically by entity kind
  const { title, subtitle, items } = useMemo<{
    title?: string;
    subtitle?: string;
    items: ContextMenuEntry[];
  }>(() => {
    if (!menu) return { items: [] };
    const { target } = menu;

    if (target.kind === 'agent') {
      const p = target.profile;
      const label = getProfileLabel(p);
      const goSettingsForProfile = (section: Parameters<typeof openSettings>[0]) => {
        setActiveProfile(p.name);
        void wsPool.ensureConnected(p.name);
        openSettings(section);
        onCloseMobileSidebar?.();
      };

      const entries: ContextMenuEntry[] = [
        {
          id: 'open-recent',
          label: '打开最近会话',
          icon: <MessageSquare className="w-4 h-4" />,
          onSelect: () => {
            setActiveProfile(p.name);
            void wsPool.ensureConnected(p.name);
            if (target.latestSessionId) {
              navigate(`/chat/${encodeURIComponent(target.latestSessionId)}`);
            } else {
              navigate('/chat');
            }
            onCloseMobileSidebar?.();
          },
        },
        {
          id: 'pick-session',
          label: '选择对话…',
          icon: <History className="w-4 h-4" />,
          onSelect: () => {
            setPickerSearch('');
            setPickerProfile(p);
          },
        },
        {
          id: 'new-session',
          label: '新建会话',
          icon: <Plus className="w-4 h-4" />,
          onSelect: () => {
            setActiveProfile(p.name);
            void wsPool.ensureConnected(p.name);
            navigate('/chat', { state: { isNew: true } });
            onCloseMobileSidebar?.();
          },
        },
        { type: 'divider' },
        {
          id: 'edit-profile-look',
          label: '编辑配置档案…',
          icon: <SlidersHorizontal className="w-4 h-4" />,
          onSelect: () => {
            setEditingProfile(p);
          },
        },
        {
          id: 'edit-model',
          label: '切换主模型',
          icon: <Cpu className="w-4 h-4" />,
          onSelect: () => goSettingsForProfile('model-main'),
        },
        {
          id: 'edit-soul',
          label: '编辑人设 (SOUL.md)',
          icon: <FilePenLine className="w-4 h-4" />,
          onSelect: () => goSettingsForProfile('profiles'),
        },
        {
          id: 'edit-skills',
          label: '技能与 MCP',
          icon: <Puzzle className="w-4 h-4" />,
          onSelect: () => goSettingsForProfile('skills'),
        },
        {
          id: 'edit-config',
          label: '高级配置',
          icon: <Settings className="w-4 h-4" />,
          onSelect: () => goSettingsForProfile('config-structured'),
        },
        { type: 'divider' },
        {
          id: 'copy-name',
          label: '复制名称',
          icon: <Copy className="w-4 h-4" />,
          onSelect: () => copyText(label, '智能体名称'),
        },
      ];

      if (p.name !== 'default') {
        entries.push({
          id: 'delete-profile',
          label: '删除档案',
          icon: <Trash2 className="w-4 h-4" />,
          danger: true,
          onSelect: () => void handleDeleteProfile(p),
        });
      }

      return {
        title: label,
        subtitle: label !== p.name ? `@${p.name}` : undefined,
        items: entries,
      };
    }

    if (target.kind === 'session') {
      const s = target.session;
      const label = s.title || s.preview || s.id;
      const prof = s.profile_name || s.profile || activeProfile;

      return {
        title: label,
        subtitle: s.model || undefined,
        items: [
          {
            id: 'open-session',
            label: '打开对话',
            icon: <MessageSquare className="w-4 h-4" />,
            onSelect: () => {
              if (prof !== activeProfile) setActiveProfile(prof);
              navigate(`/chat/${encodeURIComponent(s.id)}`);
              onCloseMobileSidebar?.();
            },
          },
          {
            id: 'pin-session',
            label: s.pinned ? '取消置顶' : '置顶会话',
            icon: s.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />,
            onSelect: () => void handlePinToggle(s),
          },
          {
            id: 'rename-session',
            label: '重命名…',
            icon: <Pencil className="w-4 h-4" />,
            onSelect: () => {
              setRenameDraft(s.title || s.preview || '');
              setRenamingSession(s);
            },
          },
          {
            id: 'archive-session',
            label: s.archived ? '取消归档' : '归档会话',
            icon: <Archive className="w-4 h-4" />,
            onSelect: () => void handleArchiveSession(s),
          },
          { type: 'divider' },
          {
            id: 'export-session',
            label: '导出 JSON',
            icon: <Download className="w-4 h-4" />,
            onSelect: () => void handleExportSession(s),
          },
          {
            id: 'copy-session-id',
            label: '复制会话 ID',
            icon: <Copy className="w-4 h-4" />,
            onSelect: () => copyText(s.id, '会话 ID'),
          },
          { type: 'divider' },
          {
            id: 'delete-session',
            label: '删除会话',
            icon: <Trash2 className="w-4 h-4" />,
            danger: true,
            onSelect: () => void handleDeleteSession(s),
          },
        ],
      };
    }

    // Group room
    const r = target.room;
    const roomId = r.room_id || r.id || '';
    const roomTitle = r.name || r.title || roomId;
    const memberCount = (r.members ?? r.participants ?? []).length;

    return {
      title: roomTitle,
      subtitle: memberCount > 0 ? `${memberCount} 位成员` : undefined,
      items: [
        {
          id: 'open-group',
          label: '打开群聊',
          icon: <MessagesSquare className="w-4 h-4" />,
          onSelect: () => {
            navigate(`/groups/${encodeURIComponent(roomId)}`);
            onCloseMobileSidebar?.();
          },
        },
        {
          id: 'refresh-group',
          label: '刷新群聊记录',
          icon: <RefreshCw className="w-4 h-4" />,
          onSelect: () => {
            void Promise.all([
              queryClient.invalidateQueries({ queryKey: ['groups'] }),
              queryClient.invalidateQueries({ queryKey: ['group-state', roomId] }),
              queryClient.invalidateQueries({ queryKey: ['group-log', roomId] }),
            ]);
            toast.success('已刷新群聊状态');
          },
        },
        {
          id: 'stop-group',
          label: '停止当前轮次',
          icon: <Square className="w-3.5 h-3.5" />,
          onSelect: () => void handleStopGroup(roomId),
        },
        { type: 'divider' },
        {
          id: 'copy-group-name',
          label: '复制群聊名称',
          icon: <Copy className="w-4 h-4" />,
          onSelect: () => copyText(roomTitle, '群聊名称'),
        },
        {
          id: 'copy-group-id',
          label: '复制房间 ID',
          icon: <Hash className="w-4 h-4" />,
          onSelect: () => copyText(roomId, '房间 ID'),
        },
      ],
    };
  }, [menu, activeProfile, currentChatId, navigate, openSettings, setActiveProfile, onCloseMobileSidebar]);

  return (
    <>
      <ContextMenu
        open={Boolean(menu)}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        asSheet={menu?.isTouch}
        title={title}
        subtitle={subtitle}
        items={items}
        onClose={onCloseMenu}
      />

      {/* Quick Session Picker Modal ("选择对话…") */}
      <Modal
        open={Boolean(pickerProfile)}
        onClose={() => setPickerProfile(null)}
        title={pickerProfile ? `${getProfileLabel(pickerProfile)} 的历史对话` : '选择对话'}
        subtitle={pickerProfile ? `@${pickerProfile.name}` : undefined}
        size="md"
        footer={
          <div className="flex w-full items-center justify-between">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!pickerProfile) return;
                setActiveProfile(pickerProfile.name);
                void wsPool.ensureConnected(pickerProfile.name);
                navigate('/chat');
                setPickerProfile(null);
                onCloseMobileSidebar?.();
              }}
            >
              <Plus className="w-3.5 h-3.5" /> 新建会话
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPickerProfile(null)}>
              关闭
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="搜索该智能体的历史对话…"
              autoFocus
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          <div className="max-h-[48vh] overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
            {pickerLoading ? (
              <div className="p-4 space-y-2.5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : filteredPickerSessions.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                暂无匹配的历史对话
              </div>
            ) : (
              filteredPickerSessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (pickerProfile) {
                      setActiveProfile(pickerProfile.name);
                      void wsPool.ensureConnected(pickerProfile.name);
                    }
                    navigate(`/chat/${encodeURIComponent(s.id)}`);
                    setPickerProfile(null);
                    onCloseMobileSidebar?.();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {pickerProfile && <BotAvatar name={pickerProfile.name} size={20} />}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {s.pinned && <Pin className="w-3 h-3 text-[var(--accent)] shrink-0" />}
                        <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {s.title || s.preview || s.id}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                        {s.message_count ?? 0} 条消息{s.model ? ` · ${s.model}` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                    {formatRelativeTime(s.updated_at ?? s.started_at)}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Official-style Bot Profile Editor Modal ("编辑配置档案") */}
      <EditProfileModal
        profile={editingProfile}
        open={Boolean(editingProfile)}
        onClose={() => setEditingProfile(null)}
      />

      {/* Quick Session Rename Modal */}
      <Modal
        open={Boolean(renamingSession)}
        onClose={() => setRenamingSession(null)}
        title="重命名会话"
        subtitle={renamingSession?.id}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setRenamingSession(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={renamingBusy}
              disabled={!renameDraft.trim()}
              onClick={() => void handleSaveRename()}
            >
              保存
            </Button>
          </>
        }
      >
        <input
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && renameDraft.trim()) void handleSaveRename();
          }}
          autoFocus
          placeholder="输入新的会话标题"
          className="w-full h-9 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
        />
      </Modal>
    </>
  );
}
