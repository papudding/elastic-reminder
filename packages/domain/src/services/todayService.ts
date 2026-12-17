import { ConflictError, NotFoundError } from '../errors.js';
import {
  taskSchema,
  todayEntrySchema,
  type DayPlan,
  type Task,
  type TimeSlot,
  type TodayEntry,
  type TodayEntrySource,
} from '../model/index.js';
import type { Clock, DayPlanRepository, IdGenerator, TaskRepository } from '../ports/index.js';
import { assertTransition, deriveProgress, isDrawable, isProgressComplete, toMinutes } from '../rules/index.js';

export interface TodayItem {
  entry: TodayEntry;
  task: Task;
  parent: Task | null;
  stepIndex: number | null;
}

export interface TodayStatusSync {
  /** 状态写着「今天」、但今天的清单里已经没有它，放回库里的条数。 */
  returned: number;
  /** 今天的清单里已经有未完成条目、状态还写着「在库」，归位成今天的条数。 */
  promoted: number;
}

export interface TodayServiceDeps {
  dayPlans: DayPlanRepository;
  tasks: TaskRepository;
  clock: Clock;
  ids: IdGenerator;
}

const SOURCE_PRIORITY: Record<TodayEntrySource, number> = { routine: 0, draw: 1, manual: 2 };

/** HH:mm 加分钟，跨天按 24h 取模（约期只在本日内用）。 */
function addMinutes(hhmm: string, minutes: number): string {
  const total = (toMinutes(hhmm) + minutes) % (24 * 60);
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export class TodayService {
  private readonly deps: TodayServiceDeps;

  constructor(deps: TodayServiceDeps) {
    this.deps = deps;
  }

  /** FR-20 / FR-32：固定项置顶，已勾完的条目不再展示（记录留在仓储里供统计）。 */
  /** 今天已经打过的固定项，给「撤销打卡」用。 */
  async completedRoutines(date: string): Promise<TodayItem[]> {
    const plan = await this.deps.dayPlans.get(date);
    const done = plan.entries.filter((entry) => entry.completedAt !== null && entry.source === 'routine');
    if (done.length === 0) {
      return [];
    }
    const tasks = await this.deps.tasks.listByIds(done.map((entry) => entry.taskId));
    const taskById = new Map(tasks.map((task) => [task.id, task]));
    const items: TodayItem[] = [];
    for (const entry of done) {
      const task = taskById.get(entry.taskId);
      if (task !== undefined) {
        items.push({ entry, task, parent: null, stepIndex: null });
      }
    }
    return items;
  }

  /**
   * 约期就在今天的任务直接放进清单（不占抽取名额）。
   * 带 dueTime 的钉在那一刻，没带的留给排布算法。
   */
  async includeDueTasks(date: string): Promise<number> {
    const tasks = await this.deps.tasks.list({ status: ['pool'] });
    const due = tasks.filter(
      (task) =>
        task.dueDate === date &&
        task.parentId === null &&
        task.kind !== 'routine' &&
        isDrawable(task),
    );
    if (due.length === 0) {
      return 0;
    }
    const plan = await this.deps.dayPlans.get(date);
    const present = new Set(plan.entries.map((entry) => entry.taskId));
    const now = this.deps.clock.now().toISOString();
    const added: TodayEntry[] = [];
    for (const task of due) {
      if (present.has(task.id)) {
        // 旧数据：约期任务进了清单但状态还留在库；顺手归位，不然完成时状态流转会被拒。
        if (task.status === 'pool') {
          await this.deps.tasks.update(
            taskSchema.parse({ ...task, status: 'today', updatedAt: now, lastTouchedAt: now }),
          );
        }
        continue;
      }
      const minutes = task.estimatedMinutes ?? 30;
      const slot =
        task.dueTime === null || task.dueTime === undefined
          ? null
          : { start: task.dueTime, end: addMinutes(task.dueTime, minutes) };
      added.push(
        todayEntrySchema.parse({
          id: this.deps.ids.next(),
          date,
          taskId: task.id,
          source: 'manual',
          recommendedSlot: slot,
          createdAt: now,
        }),
      );
      await this.deps.tasks.update(
        taskSchema.parse({ ...task, status: 'today', updatedAt: now, lastTouchedAt: now }),
      );
    }
    if (added.length === 0) {
      return 0;
    }
    await this.deps.dayPlans.save({ ...plan, entries: [...plan.entries, ...added] });
    return added.length;
  }

  async getToday(date: string): Promise<TodayItem[]> {
    const plan = await this.deps.dayPlans.get(date);
    const active = plan.entries.filter(
      (entry) => entry.completedAt === null && entry.skippedAt === null,
    );
    if (active.length === 0) {
      return [];
    }

    // 一次取齐当天的任务，再补一次父任务，避免逐条查带来的往返。
    const tasks = await this.deps.tasks.listByIds(active.map((entry) => entry.taskId));
    const taskById = new Map(tasks.map((task) => [task.id, task]));
    const parentIds = [
      ...new Set(
        tasks
          .map((task) => task.parentId)
          .filter((id): id is string => id !== null),
      ),
    ];
    const parents = parentIds.length === 0 ? [] : await this.deps.tasks.listByIds(parentIds);
    const parentById = new Map(parents.map((task) => [task.id, task]));

    const items: TodayItem[] = [];
    for (const entry of active) {
      const task = taskById.get(entry.taskId);
      if (task === undefined) {
        continue;
      }
      const parent = task.parentId === null ? null : parentById.get(task.parentId) ?? null;
      items.push({ entry, task, parent, stepIndex: task.parentId === null ? null : task.order + 1 });
    }
    return items.sort(
      (a, b) =>
        SOURCE_PRIORITY[a.entry.source] - SOURCE_PRIORITY[b.entry.source] || a.entry.order - b.entry.order,
    );
  }

  /** FR-24：进度做满才能完成，完成后归档不再进抽取池；固定项勾完即消失。 */
  /** 误点打卡的口子：只给固定项当天用，把 completedAt 清掉，条目回到清单里。 */
  async revertEntry(date: string, entryId: string): Promise<void> {
    const plan = await this.deps.dayPlans.get(date);
    const entry = this.findEntry(plan, entryId);
    if (entry.source !== 'routine') {
      throw new ConflictError('只有固定项打卡可以撤销');
    }
    if (entry.completedAt === null) {
      throw new ConflictError('这条还没打卡');
    }
    const now = this.now();
    const entries = plan.entries.map((item) =>
      item.id === entryId ? todayEntrySchema.parse({ ...item, completedAt: null, updatedAt: now }) : item,
    );
    await this.deps.dayPlans.save({ date, entries });
  }

  async completeEntry(date: string, entryId: string): Promise<void> {
    const plan = await this.deps.dayPlans.get(date);
    const entry = this.findEntry(plan, entryId);
    let task = await this.requireTask(entry.taskId);
    const now = this.now();

    if (entry.source !== 'routine') {
      if (!isProgressComplete(task.progress)) {
        throw new ConflictError('进度未满，还不能标记完成');
      }
      if (task.status === 'pool') {
        // 旧数据：条目已经在今日，任务状态还留在库；先归位，避免 pool → done 被拒。
        assertTransition('pool', 'today');
        task = taskSchema.parse({ ...task, status: 'today', updatedAt: now, lastTouchedAt: now });
        await this.deps.tasks.update(task);
      }
      assertTransition(task.status, 'done');
      assertTransition('done', 'archived');
      await this.deps.tasks.update(
        taskSchema.parse({
          ...task,
          status: 'archived',
          archivedAt: now,
          updatedAt: now,
          lastTouchedAt: now,
        }),
      );
      if (task.parentId !== null) {
        await this.refreshParentProgress(task.parentId, now);
      }
    }

    const entries = plan.entries.map((item) =>
      item.id === entryId ? todayEntrySchema.parse({ ...item, completedAt: now }) : item,
    );
    await this.deps.dayPlans.save({ date, entries });
  }

  /**
   * FR-21：回顾节点或点击「今日完成」时，扫描未完成条目连同进度放回总库。
   * 日间回顾传 slotCutoff（节点时间），还没到点的弹性任务留在清单里。
   */
  async recycleUnfinished(
    date: string,
    options: { keepRoutineEntries?: boolean; slotCutoff?: string } = {},
  ): Promise<Task[]> {
    const plan = await this.deps.dayPlans.get(date);
    const now = this.now();
    const remaining: TodayEntry[] = [];
    const recycled: Task[] = [];

    for (const entry of plan.entries) {
      if (entry.completedAt !== null || entry.skippedAt !== null) {
        // 完成与「今天隐藏」都是用户已经做过的决定，留在计划里作为记录
        remaining.push(entry);
        continue;
      }
      const task = await this.deps.tasks.get(entry.taskId);
      if (task === null) {
        continue;
      }
      if (entry.source === 'routine') {
        // 日间回顾不碰固定项；收官与「今日完成」把未打卡的固定项收起来。
        // 条目保留在计划里，旧页面迟到的打卡仍能命中，素材化时也不会重新投放。
        if (options.keepRoutineEntries === true) {
          remaining.push(entry);
        } else {
          remaining.push(
            todayEntrySchema.parse({
              ...entry,
              skippedAt: now,
              closedAt: now,
            }),
          );
        }
        continue;
      }
      if (
        options.slotCutoff !== undefined &&
        entry.recommendedSlot !== null &&
        entry.recommendedSlot.end > options.slotCutoff
      ) {
        // 回顾节点只收已经过时段的任务；下午 / 晚上还没到点的排程保持不动。
        remaining.push(entry);
        continue;
      }
      assertTransition(task.status, 'pool');
      const updated = taskSchema.parse({
        ...task,
        status: 'pool',
        updatedAt: now,
        lastTouchedAt: now,
      });
      await this.deps.tasks.update(updated);
      recycled.push(updated);
    }

    await this.deps.dayPlans.save({ date, entries: remaining });
    return recycled;
  }

  /**
   * 兜底：服务端错过收官节点时，之前几天的未完成项还挂在旧计划里。
   * 打开新的一天时把它们一并放回总库，免得任务永远停在「今天」。
   */
  async recycleBefore(date: string): Promise<Task[]> {
    const plans = await this.deps.dayPlans.listRange('0000-01-01', date);
    const recycled: Task[] = [];
    for (const plan of plans) {
      if (plan.date >= date) {
        continue;
      }
      recycled.push(...(await this.recycleUnfinished(plan.date)));
    }
    return recycled;
  }

  /**
   * 清单与任务状态的双向兜底：
   * - status 还写着「今天」、但已经不在今天清单里 → 放回库里（计划被清空、条目被别处删过）；
   * - 清单里已经有未完成条目、status 还写着「在库」→ 归位成今天。
   *
   * 后者是「约期任务进了清单却没改状态」留下的旧数据：约期一改到别天，
   * 就再没有路径会碰它，任务库会一直显示「在库」并给出会冲突的「放进今日」。
   * 已完成 / 已隐藏的条目不参与归位，避免把归档后放回库的任务又拉回今天。
   */
  async syncTodayStatus(date: string): Promise<TodayStatusSync> {
    const plan = await this.deps.dayPlans.get(date);
    const planned = new Set(plan.entries.map((entry) => entry.taskId));
    const active = new Set(
      plan.entries
        .filter((entry) => entry.completedAt === null && entry.skippedAt === null)
        .map((entry) => entry.taskId),
    );
    const now = this.now();
    const result: TodayStatusSync = { returned: 0, promoted: 0 };

    for (const task of await this.deps.tasks.list({ status: ['today'] })) {
      if (task.kind === 'routine' || planned.has(task.id)) {
        continue;
      }
      await this.deps.tasks.update(
        taskSchema.parse({ ...task, status: 'pool', updatedAt: now, lastTouchedAt: now }),
      );
      result.returned += 1;
    }

    for (const task of await this.deps.tasks.list({ status: ['pool'] })) {
      if (task.kind === 'routine' || !active.has(task.id)) {
        continue;
      }
      await this.deps.tasks.update(
        taskSchema.parse({ ...task, status: 'today', updatedAt: now, lastTouchedAt: now }),
      );
      result.promoted += 1;
    }
    return result;
  }

  /** FR-74：手动调整建议时段；传 null 表示忽略，之后不再自动排入。 */
  async setEntrySlot(date: string, entryId: string, slot: TimeSlot | null): Promise<TimeSlot | null> {
    const plan = await this.deps.dayPlans.get(date);
    this.findEntry(plan, entryId);
    if (slot !== null && toMinutes(slot.start) >= toMinutes(slot.end)) {
      throw new ConflictError('时段的结束时间必须晚于开始时间');
    }
    const entries = plan.entries.map((item) =>
      item.id === entryId
        ? todayEntrySchema.parse({ ...item, recommendedSlot: slot, slotIgnored: slot === null })
        : item,
    );
    await this.deps.dayPlans.save({ date, entries });
    return slot;
  }

  /** FR-34：手动隐藏今天的某条固定项；明天照常投放。 */
  async skipEntry(date: string, entryId: string): Promise<void> {
    const plan = await this.deps.dayPlans.get(date);
    const entry = this.findEntry(plan, entryId);
    if (entry.source !== 'routine') {
      throw new ConflictError('只有每日固定项可以隐藏，弹性任务请用「放回库里」');
    }
    const now = this.now();
    const entries = plan.entries.map((item) =>
      item.id === entryId ? todayEntrySchema.parse({ ...item, skippedAt: now }) : item,
    );
    await this.deps.dayPlans.save({ date, entries });
  }

  /** FR-22：中途想停随时可退。 */
  async returnToPool(date: string, entryId: string): Promise<Task> {
    const plan = await this.deps.dayPlans.get(date);
    const entry = this.findEntry(plan, entryId);
    const task = await this.requireTask(entry.taskId);
    const now = this.now();

    let result = task;
    if (entry.source !== 'routine') {
      assertTransition(task.status, 'pool');
      result = taskSchema.parse({
        ...task,
        status: 'pool',
        updatedAt: now,
        lastTouchedAt: now,
        lastRejectedAt: now,
      });
      await this.deps.tasks.update(result);
    }

    await this.deps.dayPlans.save({
      date,
      entries: plan.entries.filter((item) => item.id !== entryId),
    });
    return result;
  }

  /** 用户今天是否主动放回/换掉过任务；页面刷新据此不再自动补抽。 */
  async hasManualReturnOn(date: string): Promise<boolean> {
    const tasks = await this.deps.tasks.list();
    const start = new Date(`${date}T00:00:00`);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return tasks.some((task) => {
      if (task.lastRejectedAt === null) {
        return false;
      }
      const rejectedAt = new Date(task.lastRejectedAt);
      return rejectedAt >= start && rejectedAt < end;
    });
  }

  /** FR-14：从库里换掉一条今日任务。 */
  async replaceEntry(date: string, entryId: string, taskId: string): Promise<DayPlan> {
    const plan = await this.deps.dayPlans.get(date);
    const entry = this.findEntry(plan, entryId);
    if (entry.source === 'routine') {
      throw new ConflictError('每日固定项不能从任务库里替换');
    }

    const oldTask = await this.requireTask(entry.taskId);
    const newTask = await this.requireTask(taskId);
    if (!isDrawable(newTask)) {
      throw new ConflictError('只能换成在库的弹性任务');
    }
    if (plan.entries.some((item) => item.taskId === taskId)) {
      throw new ConflictError('这条任务已经在今日列表里');
    }

    const now = this.now();
    assertTransition(oldTask.status, 'pool');
    await this.deps.tasks.update(
      taskSchema.parse({
        ...oldTask,
        status: 'pool',
        updatedAt: now,
        lastTouchedAt: now,
        lastRejectedAt: now,
      }),
    );
    assertTransition(newTask.status, 'today');
    await this.deps.tasks.update(
      taskSchema.parse({ ...newTask, status: 'today', updatedAt: now, lastTouchedAt: now }),
    );

    const entries = plan.entries.filter((item) => item.id !== entryId);
    entries.push(
      todayEntrySchema.parse({
        id: this.deps.ids.next(),
        date,
        taskId,
        source: 'manual',
        order: entries.length,
        recommendedSlot: null,
        completedAt: null,
        createdAt: now,
      }),
    );
    const next: DayPlan = { date, entries };
    await this.deps.dayPlans.save(next);
    return next;
  }

  private findEntry(plan: DayPlan, entryId: string): TodayEntry {
    const entry = plan.entries.find((item) => item.id === entryId);
    if (entry === undefined) {
      throw new NotFoundError(`今日条目 ${entryId}`);
    }
    return entry;
  }

  private async requireTask(taskId: string): Promise<Task> {
    const task = await this.deps.tasks.get(taskId);
    if (task === null) {
      throw new NotFoundError(`任务 ${taskId}`);
    }
    return task;
  }

  private async refreshParentProgress(parentId: string, now: string): Promise<void> {
    const parent = await this.deps.tasks.get(parentId);
    if (parent === null) {
      return;
    }
    const siblings = await this.deps.tasks.list({ parentId });
    await this.deps.tasks.update(
      taskSchema.parse({
        ...parent,
        progress: deriveProgress(parent, siblings),
        updatedAt: now,
        lastTouchedAt: now,
      }),
    );
  }

  private now(): string {
    return this.deps.clock.now().toISOString();
  }
}
