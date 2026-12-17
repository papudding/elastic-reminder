import type { Task } from '@elastic-reminder/domain';

export interface PoolPageData {
  tasks: Task[];
  stale: { remind: Task[]; freeze: Task[] };
}

/** 任务库整页数据，一个往返拿全；带本地日期让服务端顺手对一次今日状态。 */
export async function fetchPoolPage(date: string): Promise<PoolPageData> {
  const response = await fetch(`/api/page/pool?date=${encodeURIComponent(date)}`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`加载失败：HTTP ${response.status}`);
  }
  return (await response.json()) as PoolPageData;
}

export interface TodayPageData {
  items: unknown[];
  context: unknown;
  tasks: unknown[];
  doneToday: number;
  acks: unknown[];
  settings: unknown;
}

/** 今日整页数据：排布 → 今日列表 → 上下文 → 任务 → 统计 → 确认账本，一次往返。 */
export async function fetchTodayPage(date: string): Promise<TodayPageData> {
  const response = await fetch(`/api/page/today?date=${date}`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`加载失败：HTTP ${response.status}`);
  }
  return (await response.json()) as TodayPageData;
}
