import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface PromptTemplate {
  id: string;
  title: string;
  content: string;
  tag?: string;
}

const DEFAULT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'tpl-ops-health',
    title: '服务器与网关体检',
    tag: '运维',
    content: '请检查当前服务器的 CPU、内存、磁盘、运行中服务以及 Hermes 网关的健康状态，只列出需要关注的风险项和建议操作。',
  },
  {
    id: 'tpl-daily-summary',
    title: '总结结论与待办清单',
    tag: '通用',
    content: '帮我提炼刚才讨论中的核心结论、尚未解决的问题，以及按优先级排列的下一步待办清单。',
  },
  {
    id: 'tpl-code-review',
    title: '审查工作区最新改动',
    tag: '开发',
    content: '请检查当前工作区的 git diff，按严重程度指出潜在 Bug、边界情况和性能/安全改进建议。',
  },
  {
    id: 'tpl-cron-debug',
    title: '排查定时任务异常',
    tag: '巡检',
    content: '查看最近一次定时任务执行记录与报错日志，定位失败原因并给出可直接落地的修复方案。',
  },
];

interface TemplatesState {
  templates: PromptTemplate[];
  addTemplate: (tpl: Omit<PromptTemplate, 'id'>) => void;
  updateTemplate: (id: string, patch: Partial<Omit<PromptTemplate, 'id'>>) => void;
  removeTemplate: (id: string) => void;
}

export const useTemplatesStore = create<TemplatesState>()(
  persist(
    (set) => ({
      templates: DEFAULT_TEMPLATES,
      addTemplate: (tpl) =>
        set((s) => ({
          templates: [
            {
              id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              title: tpl.title.trim(),
              content: tpl.content.trim(),
              tag: tpl.tag?.trim() || undefined,
            },
            ...s.templates,
          ],
        })),
      updateTemplate: (id, patch) =>
        set((s) => ({
          templates: s.templates.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        })),
      removeTemplate: (id) =>
        set((s) => ({
          templates: s.templates.filter((t) => t.id !== id),
        })),
    }),
    {
      name: 'hermes-prompt-templates-v1',
    },
  ),
);
