import type { Task } from '@elastic-reminder/domain';

export interface PoolPageData {
  tasks: Task[];
  stale: { remind: Task[]; freeze: Task[] };
}

/** 任务库整页数据，一个往返拿全。 */
export async function fetchPoolPage(): Promise<PoolPageData> {
  const response = await fetch('/api/page/pool', { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`加载失败：HTTP ${response.status}`);
  }
  return (await response.json()) as PoolPageData;
}
