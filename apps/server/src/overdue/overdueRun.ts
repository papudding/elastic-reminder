import type { ServerContainer } from '../container.js';
import type { Task } from '@elastic-reminder/domain';

export interface OverdueResult {
  date: string;
  counted: number;
}

/** 只有还在池里 / 今日清单里的任务才计逾期；归档、冷冻、已完成的都不算。 */
export function countsAsOverdue(task: Pick<Task, 'status'>): boolean {
  return task.status === 'pool' || task.status === 'today';
}

/**
 * 逾期结算：按决定在 24:00 跑。
 * 只处理「约期已过、还在池子里、今天还没计过」的任务，`overdueCountedOn` 保证一天只加一次。
 */
export async function overdueRun(container: ServerContainer, date: string): Promise<OverdueResult> {
  const { services, repositories } = container;
  const tasks = await services.taskPool.listPool();
  let counted = 0;
  for (const task of tasks) {
    if (!countsAsOverdue(task)) {
      continue;
    }
    const due = task.dueDate ?? null;
    if (due === null || due >= date) {
      continue;
    }
    if ((task.overdueCountedOn ?? null) === date) {
      continue;
    }
    await repositories.tasks.update({
      ...task,
      overdueCount: (task.overdueCount ?? 0) + 1,
      overdueCountedOn: date,
      updatedAt: new Date().toISOString(),
    });
    counted += 1;
  }
  return { date, counted };
}
