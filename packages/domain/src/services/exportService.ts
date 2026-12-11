import type { DayPlan, Task } from '../model/index.js';
import type { Clock, DayPlanRepository, TaskRepository } from '../ports/index.js';

export interface ExportBundle {
  version: 1;
  exportedAt: string;
  tasks: Task[];
  dayPlans: DayPlan[];
}

export interface ExportServiceDeps {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  clock: Clock;
}

/** NFR-06：任务与进度可导出，避免被单一工具锁住。 */
export class ExportService {
  private readonly deps: ExportServiceDeps;

  constructor(deps: ExportServiceDeps) {
    this.deps = deps;
  }

  /** 导出全部任务（含子任务、归档与进度）和每日计划（含完成与隐藏状态）。 */
  async exportAll(): Promise<ExportBundle> {
    const [tasks, dayPlans] = await Promise.all([
      this.deps.tasks.list(),
      this.deps.dayPlans.listRange('0000-01-01', '9999-12-31'),
    ]);
    return { version: 1, exportedAt: this.deps.clock.now().toISOString(), tasks, dayPlans };
  }
}