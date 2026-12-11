import { NotImplementedError } from '../errors.js';
import type { DrawCandidate } from '../rules/index.js';
import { collectCandidates } from '../rules/index.js';
import type { DayPlan, TodayEntry } from '../model/index.js';
import type { DayPlanRepository, SettingsRepository, TaskRepository } from '../ports/index.js';

export interface DrawOptions {
  /** 留空则按设置里的 2～3 条抽取。 */
  count?: number;
}

export interface DrawResult {
  entries: TodayEntry[];
  plan: DayPlan;
  reasons: Record<string, string>;
}

export interface DrawServiceDeps {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  settings: SettingsRepository;
}

export class DrawService {
  private readonly deps: DrawServiceDeps;

  constructor(deps: DrawServiceDeps) {
    this.deps = deps;
  }

  /** FR-11 / FR-13：候选只来自在库弹性任务，抽取粒度取设置里的偏好（FR-15）。 */
  async listCandidates(): Promise<DrawCandidate[]> {
    const settings = await this.deps.settings.get();
    const tasks = await this.deps.tasks.list();
    return collectCandidates(tasks, settings.drawGranularity);
  }

  /** FR-10 / FR-12：抽 2～3 条，且至少含一条轻量任务。 */
  async draw(_date: string, _options?: DrawOptions): Promise<DrawResult> {
    throw new NotImplementedError('FR-10 每日抽取');
  }
}
