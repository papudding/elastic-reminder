import type { Task } from '@elastic-reminder/domain';

export type PoolFilter = 'all' | 'work' | 'personal' | 'light' | 'stale' | 'frozen' | 'archived';

export function groupChildren(tasks: Task[]): Record<string, Task[]> {
  const result: Record<string, Task[]> = {};
  for (const task of tasks) {
    if (task.parentId === null) {
      continue;
    }
    const list = result[task.parentId] ?? [];
    list.push(task);
    result[task.parentId] = list;
  }
  return result;
}

/** 撤销拆分：只给还没动过的子任务，动过的删掉会丢进度。 */
export function canRemoveSubtask(task: Task): boolean {
  return task.parentId !== null && task.status === 'pool' && task.progress === 0;
}

/** FR-06 / FR-93：按标签、轻重、滞留、冷冻与归档筛选；归档只在归档视图里出现。 */
export function matchesFilter(task: Task, filter: PoolFilter, staleIds: Set<string>): boolean {
  if (filter === 'archived') {
    return task.status === 'archived';
  }
  if (task.status === 'archived') {
    return false;
  }
  if (filter === 'work') {
    return task.tags.includes('work');
  }
  if (filter === 'personal') {
    return task.tags.includes('personal');
  }
  if (filter === 'light') {
    return task.weight === 'light';
  }
  if (filter === 'stale') {
    return staleIds.has(task.id);
  }
  if (filter === 'frozen') {
    return task.status === 'frozen';
  }
  return task.status !== 'frozen';
}
