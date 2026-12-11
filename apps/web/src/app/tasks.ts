import type { Task } from '@elastic-reminder/domain';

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
