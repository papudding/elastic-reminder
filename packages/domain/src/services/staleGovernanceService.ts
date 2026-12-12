import { ConflictError, NotFoundError } from '../errors.js';
import { taskSchema, type Task } from '../model/index.js';
import type { Clock, SettingsRepository, TaskRepository } from '../ports/index.js';
import { assertTransition } from '../rules/index.js';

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

  /** 任务库页要同时看提醒和冷冻两批，共用一次库读取，别再各扫一遍。 */
  async inspect(freezeDays?: number): Promise<{ remind: Task[]; freeze: Task[] }> {
    const [settings, tasks] = await Promise.all([
      this.deps.settings.get(),
      this.deps.tasks.list({ kind: 'flexible', status: ['pool'] }),
    ]);
    const now = this.deps.clock.now().getTime();
    const hit = (days: number, task: Task): boolean => Date.parse(task.lastTouchedAt) <= now - days * DAY_MS;
    const byAge = (a: Task, b: Task): number => a.lastTouchedAt.localeCompare(b.lastTouchedAt);
    return {
      remind: tasks.filter((task) => hit(settings.staleRemindDays, task)).sort(byAge),
      freeze: tasks.filter((task) => hit(freezeDays ?? settings.staleFreezeDays, task)).sort(byAge),
    };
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

  /** FR-63：约半年没碰的在库任务移入冷冻区，不占今日视野；最后触动时间保持不变。 */
  async freezeStale(): Promise<Task[]> {
    const settings = await this.deps.settings.get();
    const candidates = await this.scanStale(settings.staleFreezeDays);
    const now = this.deps.clock.now().toISOString();
    const frozen: Task[] = [];
    for (const task of candidates) {
      assertTransition(task.status, 'frozen');
      const updated = taskSchema.parse({ ...task, status: 'frozen', updatedAt: now });
      await this.deps.tasks.update(updated);
      frozen.push(updated);
    }
    return frozen;
  }

  /** FR-63：冷冻区里想翻再翻，解冻后回到在库。 */
  async unfreeze(taskId: string): Promise<Task> {
    const task = await this.deps.tasks.get(taskId);
    if (task === null) {
      throw new NotFoundError(`任务 ${taskId}`);
    }
    if (task.status !== 'frozen') {
      throw new ConflictError('只有冷冻中的任务可以解冻');
    }
    const now = this.deps.clock.now().toISOString();
    const updated = taskSchema.parse({ ...task, status: 'pool', updatedAt: now });
    await this.deps.tasks.update(updated);
    return updated;
  }
}