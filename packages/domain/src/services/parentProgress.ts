import { taskSchema, type Task } from '../model/index.js';
import type { TaskRepository } from '../ports/index.js';
import { deriveProgress } from '../rules/index.js';

export interface RefreshParentProgressOptions {
  /** 子任务被删光时怎么处理进度：reset 归 0，默认保留父任务原值。 */
  whenNoSubtasks?: 'keep' | 'reset';
}

/**
 * 子任务集合一变，父任务进度就要跟着重算。
 * 勾选、新增、撤销、删除子任务都走这里，避免每个入口各写一遍。
 */
export async function refreshParentProgress(
  tasks: TaskRepository,
  parentId: string,
  now: string,
  options: RefreshParentProgressOptions = {},
): Promise<Task | null> {
  const parent = await tasks.get(parentId);
  if (parent === null) {
    return null;
  }
  const children = await tasks.list({ parentId });
  const progress =
    children.length === 0
      ? options.whenNoSubtasks === 'reset'
        ? 0
        : parent.progress
      : deriveProgress(parent, children);
  const updated = taskSchema.parse({
    ...parent,
    progress,
    updatedAt: now,
    lastTouchedAt: now,
  });
  await tasks.update(updated);
  return updated;
}
