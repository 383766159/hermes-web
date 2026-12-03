import { create } from 'zustand';

export interface QueuedMessage<TAtt = any> {
  id: string;
  text: string;
  attachments: TAtt[];
  createdAt: number;
}

interface QueueStoreState {
  queues: Record<string, QueuedMessage[]>;
  parked: Record<string, boolean>;
  enqueue: <TAtt = any>(key: string, text: string, attachments: TAtt[]) => QueuedMessage<TAtt>;
  remove: (key: string, id: string) => void;
  take: <TAtt = any>(key: string, id: string) => QueuedMessage<TAtt> | null;
  shift: <TAtt = any>(key: string) => QueuedMessage<TAtt> | null;
  setParked: (key: string, value: boolean) => void;
  clear: (key: string) => void;
}

const EMPTY_LIST: QueuedMessage[] = [];

export function emptyQueueList<TAtt = any>(): QueuedMessage<TAtt>[] {
  return EMPTY_LIST as QueuedMessage<TAtt>[];
}

export const useQueueStore = create<QueueStoreState>((set, get) => ({
  queues: {},
  parked: {},

  enqueue: (key, text, attachments) => {
    const entry: QueuedMessage = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      text,
      attachments,
      createdAt: Date.now(),
    };
    set((state) => ({
      queues: {
        ...state.queues,
        [key]: [...(state.queues[key] ?? []), entry],
      },
      parked: {
        ...state.parked,
        [key]: false,
      },
    }));
    return entry;
  },

  remove: (key, id) => {
    set((state) => {
      const list = state.queues[key];
      if (!list) return state;
      const next = list.filter((item) => item.id !== id);
      const nextQueues = { ...state.queues };
      const nextParked = { ...state.parked };
      if (next.length === 0) {
        delete nextQueues[key];
        delete nextParked[key];
      } else {
        nextQueues[key] = next;
      }
      return { queues: nextQueues, parked: nextParked };
    });
  },

  take: (key, id) => {
    const list = get().queues[key];
    if (!list) return null;
    const found = list.find((item) => item.id === id) ?? null;
    if (!found) return null;
    get().remove(key, id);
    return found;
  },

  shift: (key) => {
    const list = get().queues[key];
    if (!list || list.length === 0) return null;
    const [head, ...rest] = list;
    set((state) => {
      const nextQueues = { ...state.queues };
      const nextParked = { ...state.parked };
      if (rest.length === 0) {
        delete nextQueues[key];
        delete nextParked[key];
      } else {
        nextQueues[key] = rest;
      }
      return { queues: nextQueues, parked: nextParked };
    });
    return head;
  },

  setParked: (key, value) => {
    set((state) => {
      if (!value) {
        const nextParked = { ...state.parked };
        delete nextParked[key];
        return { parked: nextParked };
      }
      // Only park if there are queued items
      if (!(state.queues[key]?.length)) return state;
      return {
        parked: {
          ...state.parked,
          [key]: true,
        },
      };
    });
  },

  clear: (key) => {
    set((state) => {
      const nextQueues = { ...state.queues };
      const nextParked = { ...state.parked };
      delete nextQueues[key];
      delete nextParked[key];
      return { queues: nextQueues, parked: nextParked };
    });
  },
}));
