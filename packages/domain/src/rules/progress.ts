import type { Task } from '../model/index.js';

export function clampProgress(value: number): number {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function isProgressComplete(progress: number): boolean {
  return progress >= 100;
}

/** FR-23：子任务勾选结果汇总成主任务进度；没有子任务时沿用手填进度。 */
export function deriveProgress(task: Task, subtasks: Task[]): number {
  if (subtasks.length === 0) {
    return task.progress;
  }
  const done = subtasks.filter((subtask) => subtask.status === 'done' || subtask.status === 'archived').length;
  return clampProgress((done / subtasks.length) * 100);
}
