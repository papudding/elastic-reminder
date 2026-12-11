import { NotImplementedError } from '../errors.js';
import type { DayPlan, Task, TodayEntry, TodayEntrySource } from '../model/index.js';
import type { DayPlanRepository, TaskRepository } from '../ports/index.js';

export interface TodayItem {
  entry: TodayEntry;
  task: Task;
  parent: Task | null;
  stepIndex: number | null;
}

export interface TodayServiceDeps {
  dayPlans: DayPlanRepository;
  tasks: TaskRepository;
}

const SOURCE_PRIORITY: Record<TodayEntrySource, number> = { routine: 0, draw: 1, manual: 2 };

export class TodayService {
  private readonly deps: TodayServiceDeps;

  constructor(deps: TodayServiceDeps) {
    this.deps = deps;
  }

  /** FR-20 / FR-32：固定项置顶，已勾完的条目不再展示（记录留在仓储里供统计）。 */
  async getToday(date: string): Promise<TodayItem[]> {
    const plan = await this.deps.dayPlans.get(date);
    const items: TodayItem[] = [];
    for (const entry of plan.entries) {
      if (entry.completedAt !== null) {
        continue;
      }
      const task = await this.deps.tasks.get(entry.taskId);
      if (task === null) {
        continue;
      }
      const parent = task.parentId === null ? null : await this.deps.tasks.get(task.parentId);
      items.push({ entry, task, parent, stepIndex: task.parentId === null ? null : task.order + 1 });
    }
    return items.sort(
      (a, b) =>
        SOURCE_PRIORITY[a.entry.source] - SOURCE_PRIORITY[b.entry.source] || a.entry.order - b.entry.order,
    );
  }

  /** FR-24：完成后归档，不再进入抽取池。 */
  async completeEntry(_date: string, _entryId: string): Promise<void> {
    throw new NotImplementedError('FR-24 完成今日条目');
  }

  /** FR-21：回顾节点或点击「今日完成」时，扫描未完成条目连同进度放回总库。 */
  async recycleUnfinished(_date: string): Promise<Task[]> {
    throw new NotImplementedError('FR-21 未完成任务自动回库');
  }

  /** FR-22：中途想停随时可退。 */
  async returnToPool(_date: string, _entryId: string): Promise<Task> {
    throw new NotImplementedError('FR-22 手动放回库里');
  }

  /** FR-14：从库里换掉一条今日任务。 */
  async replaceEntry(_date: string, _entryId: string, _taskId: string): Promise<DayPlan> {
    throw new NotImplementedError('FR-14 手动更换今日任务');
  }
}
