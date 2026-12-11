import { NotImplementedError } from '../errors.js';
import type { Task } from '../model/index.js';
import type { Clock, SettingsRepository, TaskRepository } from '../ports/index.js';

export interface StaleGovernanceServiceDeps {
  tasks: TaskRepository;
  settings: SettingsRepository;
  clock: Clock;
}

const DAY_MS = 86_400_000;

/** P1 / P2：长期滞留任务治理，阈值口径见附录 B 待确认项。 */
export class StaleGovernanceService {
  private readonly deps: StaleGovernanceServiceDeps;

  constructor(deps: StaleGovernanceServiceDeps) {
    this.deps = deps;
  }

  /** FR-60：按最后触动时间识别在库弹性任务里长期未触动的，从旧到新。 */
  async scanStale(days: number): Promise<Task[]> {
    const cutoff = this.deps.clock.now().getTime() - days * DAY_MS;
    const tasks = await this.deps.tasks.list({ kind: 'flexible', status: ['pool'] });
    return tasks
      .filter((task) => Date.parse(task.lastTouchedAt) <= cutoff)
      .sort((a, b) => a.lastTouchedAt.localeCompare(b.lastTouchedAt));
  }

  /** FR-61：约一年未触动，提示「这事儿还想去吗」。 */
  async listRemindCandidates(): Promise<Task[]> {
    const settings = await this.deps.settings.get();
    return this.scanStale(settings.staleRemindDays);
  }

  /** FR-62：季度快速扫库，全部在库弹性任务按最久未触动排前。 */
  async quarterlySweep(): Promise<Task[]> {
    const tasks = await this.deps.tasks.list({ kind: 'flexible', status: ['pool'] });
    return [...tasks].sort((a, b) => a.lastTouchedAt.localeCompare(b.lastTouchedAt));
  }

  /** FR-63（P2）：约半年没碰的任务移入冷冻区，从今日视野隐藏。 */
  async freezeStale(): Promise<Task[]> {
    throw new NotImplementedError('FR-63 冷冻区');
  }
}