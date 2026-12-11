import type { DayContext, DayPlan, Settings, Task } from '../model/index.js';
import type {
  Clock,
  DayContextRepository,
  DayPlanRepository,
  SettingsRepository,
  TaskRepository,
} from '../ports/index.js';

export interface ExportBundle {
  version: 1;
  exportedAt: string;
  tasks: Task[];
  dayPlans: DayPlan[];
  settings: Settings;
  dayContexts: DayContext[];
}

export interface ExportServiceDeps {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  settings: SettingsRepository;
  dayContexts: DayContextRepository;
  clock: Clock;
}

/** NFR-06：任务与进度可导出，避免被单一工具锁住。 */
export class ExportService {
  private readonly deps: ExportServiceDeps;

  constructor(deps: ExportServiceDeps) {
    this.deps = deps;
  }

  /** 导出全部任务（含子任务、归档与进度）、每日计划、设置与日上下文。 */
  async exportAll(): Promise<ExportBundle> {
    const [tasks, dayPlans, settings, dayContexts] = await Promise.all([
      this.deps.tasks.list(),
      this.deps.dayPlans.listRange('0000-01-01', '9999-12-31'),
      this.deps.settings.get(),
      this.deps.dayContexts.listRange('0000-01-01', '9999-12-31'),
    ]);
    return { version: 1, exportedAt: this.deps.clock.now().toISOString(), tasks, dayPlans, settings, dayContexts };
  }
}