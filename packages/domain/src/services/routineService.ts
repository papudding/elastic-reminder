import { ConflictError, NotFoundError } from '../errors.js';
import {
  createTaskInputSchema,
  taskSchema,
  todayEntrySchema,
  type CreateTaskInput,
  type Cycle,
  type DayPlan,
  type Task,
  type TodayEntry,
  type UpdateTaskInput,
} from '../model/index.js';
import type { Clock, DayContextRepository, DayPlanRepository, IdGenerator, TaskRepository } from '../ports/index.js';
import { formatMinutes, isRoutineActive, SLOT_DEFAULT_MINUTES, toMinutes } from '../rules/index.js';
import type { TaskPoolService } from './taskPoolService.js';

export interface RoutineServiceDeps {
  taskPool: TaskPoolService;
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  dayContexts: DayContextRepository;
  clock: Clock;
  ids: IdGenerator;
}

export class RoutineService {
  private readonly deps: RoutineServiceDeps;

  constructor(deps: RoutineServiceDeps) {
    this.deps = deps;
  }

  /** FR-30：每日固定项独立分区，与弹性任务库分开管理。 */
  async listRoutines(): Promise<Task[]> {
    return this.deps.tasks.list({ kind: 'routine', parentId: null });
  }

  async createRoutine(input: CreateTaskInput): Promise<Task> {
    const parsed = createTaskInputSchema.parse(input);
    if (parsed.cycle === null) {
      throw new ConflictError('每日固定项必须指定周期');
    }
    return this.deps.taskPool.createTask({ ...parsed, kind: 'routine', parentId: null });
  }

  async updateRoutine(id: string, input: UpdateTaskInput): Promise<Task> {
    return this.deps.taskPool.updateTask(id, input);
  }

  /**
   * 固定项的时间点：今天还没做的固定项当场挪过去，明天起由排布直接钉住。
   * 传 null 表示取消固定时间。
   */
  async setFixedTime(id: string, fixedTime: string | null, date: string): Promise<Task> {
    const task = await this.deps.tasks.get(id);
    if (task === null) {
      throw new NotFoundError(`任务 ${id}`);
    }
    if (task.kind !== 'routine') {
      throw new ConflictError('只有每日固定项可以设固定时间');
    }
    const updated = await this.deps.taskPool.updateTask(id, { fixedTime });
    if (fixedTime === null) {
      return updated;
    }
    const plan = await this.deps.dayPlans.get(date);
    const entry = plan.entries.find(
      (item) => item.taskId === id && item.completedAt === null && item.skippedAt === null,
    );
    if (entry === undefined) {
      return updated;
    }
    const start = toMinutes(fixedTime);
    const duration = task.estimatedMinutes ?? SLOT_DEFAULT_MINUTES[task.weight];
    const slot = { start: formatMinutes(start), end: formatMinutes(start + duration) };
    const entries = plan.entries.map((item) =>
      item.id === entry.id
        ? todayEntrySchema.parse({ ...item, recommendedSlot: slot, suggestedSlot: slot, slotIgnored: false })
        : item,
    );
    await this.deps.dayPlans.save({ date, entries });
    return updated;
  }

  async deleteRoutine(id: string): Promise<void> {
    await this.deps.taskPool.deleteTask(id);
  }

  /** FR-34：固定项手动降级进弹性库，从此参与抽取。 */
  async demoteToFlexible(id: string): Promise<Task> {
    const task = await this.deps.tasks.get(id);
    if (task === null) {
      throw new NotFoundError(`任务 ${id}`);
    }
    if (task.kind !== 'routine') {
      throw new ConflictError('只有每日固定项可以降级');
    }
    const now = this.deps.clock.now().toISOString();
    const updated = taskSchema.parse({
      ...task,
      kind: 'flexible',
      cycle: null,
      cycleWeekday: null,
      fixedTime: null,
      status: 'pool',
      updatedAt: now,
      lastTouchedAt: now,
    });
    await this.deps.tasks.update(updated);
    // 已投放的固定项条目一并清掉，避免降级后仍以打卡卡片出现。
    const plans = await this.deps.dayPlans.listRange('0000-01-01', '9999-12-31');
    for (const plan of plans) {
      const entries = plan.entries.filter(
        (entry) => !(entry.taskId === id && entry.source === 'routine'),
      );
      if (entries.length !== plan.entries.length) {
        await this.deps.dayPlans.save({ date: plan.date, entries });
      }
    }
    return updated;
  }

  /**
   * 改重复周期。今天不再匹配就把今天这条撤掉（只撤没动过的），
   * 改成匹配今天则立刻补进来，不用等下次打开。
   */
  async setCycle(
    id: string,
    cycle: Cycle,
    cycleWeekday: number | null,
    date: string,
    cycleWeekdays: number[] = [],
  ): Promise<Task> {
    const task = await this.deps.tasks.get(id);
    if (task === null) {
      throw new NotFoundError(`任务 ${id}`);
    }
    if (task.kind !== 'routine') {
      throw new ConflictError('只有每日固定项可以改周期');
    }
    const days = cycle === 'weekly' ? [...new Set(cycleWeekdays)].sort((a, b) => a - b) : [];
    const updated = await this.deps.taskPool.updateTask(id, {
      cycle,
      cycleWeekday: cycle === 'weekly' ? (days[0] ?? cycleWeekday) : null,
      cycleWeekdays: days,
    });
    await this.reconcileToday(updated, date);
    return updated;
  }

  private async reconcileToday(routine: Task, date: string): Promise<void> {
    const context = await this.deps.dayContexts.get(date);
    const active = isRoutineActive(routine.cycle ?? 'daily', date, context, routine.cycleWeekday, routine.cycleWeekdays);
    const plan = await this.deps.dayPlans.get(date);
    const entry = plan.entries.find((item) => item.taskId === routine.id);
    if (active) {
      if (entry === undefined) {
        await this.materializeForDate(date);
      }
      return;
    }
    if (entry === undefined) {
      return;
    }
    const touched = entry.completedAt !== null || entry.skippedAt !== null || routine.progress > 0;
    if (touched) {
      return;
    }
    await this.deps.dayPlans.save({ date, entries: plan.entries.filter((item) => item.id !== entry.id) });
  }

  /** FR-34：统计窗口内每条固定项被手动隐藏的次数。 */
  async skipCounts(from: string, to: string): Promise<{ taskId: string; count: number }[]> {
    const plans = await this.deps.dayPlans.listRange(from, to);
    const counts = new Map<string, number>();
    for (const plan of plans) {
      for (const entry of plan.entries) {
        if (entry.source !== 'routine' || entry.skippedAt === null || entry.closedAt !== null) {
          continue;
        }
        counts.set(entry.taskId, (counts.get(entry.taskId) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([taskId, count]) => ({ taskId, count }))
      .sort((a, b) => b.count - a.count || a.taskId.localeCompare(b.taskId));
  }

  /** FR-31 / FR-32 / FR-33：按周期投放进今日列表最前，不占弹性抽取名额。 */
  async materializeForDate(date: string): Promise<DayPlan> {
    const context = await this.deps.dayContexts.get(date);
    const routines = await this.deps.tasks.list({ kind: 'routine', parentId: null });
    const plan = await this.deps.dayPlans.get(date);
    const existing = new Set(plan.entries.map((entry) => entry.taskId));
    const now = this.deps.clock.now().toISOString();

    const added: TodayEntry[] = [];
    for (const routine of routines) {
      if (existing.has(routine.id) || routine.status === 'archived' || routine.status === 'frozen') {
        continue;
      }
      if (!isRoutineActive(routine.cycle ?? 'daily', date, context, routine.cycleWeekday, routine.cycleWeekdays)) {
        continue;
      }
      added.push(
        todayEntrySchema.parse({
          id: this.deps.ids.next(),
          date,
          taskId: routine.id,
          source: 'routine',
          order: added.length,
          recommendedSlot: null,
          completedAt: null,
          createdAt: now,
        }),
      );
    }

    if (added.length === 0) {
      return plan;
    }
    const next: DayPlan = { date, entries: [...plan.entries, ...added] };
    await this.deps.dayPlans.save(next);
    return next;
  }
}
