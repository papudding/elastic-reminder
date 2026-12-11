import type { DrawGranularity, Task } from '../model/index.js';

export interface DrawCandidate {
  task: Task;
  /** 按子任务抽取时带上所属主任务，用于展示「第几步」。 */
  parent: Task | null;
  stepIndex: number | null;
}

export function isDrawable(task: Task): boolean {
  return task.kind === 'flexible' && task.status === 'pool';
}

/** FR-11 / FR-13：只从在库的弹性任务里取，回库任务带着进度重新成为候选。 */
export function collectCandidates(tasks: Task[], granularity: DrawGranularity): DrawCandidate[] {
  if (granularity === 'parent') {
    return tasks
      .filter((task) => task.parentId === null && isDrawable(task))
      .map((task) => ({ task, parent: null, stepIndex: null }));
  }

  const byId = new Map(tasks.map((task) => [task.id, task]));
  const candidates: DrawCandidate[] = [];
  for (const task of tasks) {
    if (task.parentId === null || !isDrawable(task)) {
      continue;
    }
    const parent = byId.get(task.parentId) ?? null;
    if (parent === null || parent.status === 'archived' || parent.status === 'frozen') {
      continue;
    }
    candidates.push({ task, parent, stepIndex: task.order + 1 });
  }
  return candidates;
}
