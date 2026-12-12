import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const ALL_REVIEW_NODES = ['09:00', '14:00', '17:00', '22:00'] as const;

export interface ReminderState {
  /** 应用里勾选的节点；没同步过时为空数组。 */
  reviewNodes: string[];
  notificationsEnabled: boolean;
  /** 每次同步写入；为 null 表示页面从没把设置推上来，服务端不擅自推送。 */
  syncedAt: string | null;
  /** date -> 当天已推送过的节点。 */
  pushed: Record<string, string[]>;
}

export interface ReminderStore {
  read(): Promise<ReminderState>;
  /** 只更新节点开关与同步时间，保留已推送记录。 */
  saveSchedule(input: { reviewNodes: string[]; notificationsEnabled: boolean }, now: Date): Promise<ReminderState>;
  markPushed(date: string, nodes: string[]): Promise<void>;
}

const KEEP_DAYS = 14;

const EMPTY: ReminderState = {
  reviewNodes: [],
  notificationsEnabled: false,
  syncedAt: null,
  pushed: {},
};

function isValid(raw: unknown): raw is ReminderState {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const value = raw as Partial<ReminderState>;
  return Array.isArray(value.reviewNodes) && typeof value.pushed === 'object' && value.pushed !== null;
}

function prune(pushed: Record<string, string[]>, today: string): Record<string, string[]> {
  const cutoff = new Date(`${today}T00:00:00.000Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - KEEP_DAYS);
  const keepFrom = cutoff.toISOString().slice(0, 10);
  return Object.fromEntries(
    Object.entries(pushed).filter(([date]) => date >= keepFrom).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, KEEP_DAYS),
  );
}

/** 提醒设置落在 dataDir 的 JSON 里：只是一份时间表，不放任务数据。 */
export function createFileReminderStore(path: string): ReminderStore {
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<ReminderState> {
    try {
      const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
      if (!isValid(raw)) {
        return { ...EMPTY };
      }
      return {
        reviewNodes: raw.reviewNodes,
        notificationsEnabled: raw.notificationsEnabled === true,
        syncedAt: typeof raw.syncedAt === 'string' ? raw.syncedAt : null,
        pushed: raw.pushed,
      };
    } catch {
      return { ...EMPTY };
    }
  }

  async function persist(state: ReminderState): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.tmp`;
    await writeFile(temporary, JSON.stringify(state, null, 2), 'utf8');
    await rename(temporary, path);
  }

  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    read: () => serial(load),
    saveSchedule: (input, now) =>
      serial(async () => {
        const state = await load();
        const next: ReminderState = {
          ...state,
          reviewNodes: [...new Set(input.reviewNodes)].sort(),
          notificationsEnabled: input.notificationsEnabled,
          syncedAt: now.toISOString(),
        };
        await persist(next);
        return next;
      }),
    markPushed: (date, nodes) =>
      serial(async () => {
        const state = await load();
        if (nodes.length === 0) {
          return;
        }
        const merged = [...new Set([...(state.pushed[date] ?? []), ...nodes])].sort();
        await persist({ ...state, pushed: prune({ ...state.pushed, [date]: merged }, date) });
      }),
  };
}
