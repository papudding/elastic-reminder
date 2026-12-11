import { ConflictError, NotFoundError } from '../errors.js';
import { DAY_WINDOW_END, DAY_WINDOW_START, FRAGMENT_WINDOW_MINUTES } from '../constants.js';
import { taskSchema, todayEntrySchema, type DayPlan, type TodayEntry } from '../model/index.js';
import type {
  Clock,
  DayContextRepository,
  DayPlanRepository,
  IdGenerator,
  RandomSource,
  SettingsRepository,
  TaskRepository,
} from '../ports/index.js';
import {
  assertTransition,
  collectCandidates,
  defaultDayContext,
  freeWindows,
  isDrawable,
  selectDraw,
  toMinutes,
  type DrawCandidate,
} from '../rules/index.js';

export interface DrawOptions {
  /** 留空则按设置里的抽取下限（默认 2 条）。 */
  count?: number;
}

export interface DrawResult {
  entries: TodayEntry[];
  plan: DayPlan;
  /** 没抽到任务时说明原因，例如当天没有空闲缝隙。 */
  reasons: Record<string, string>;
}

export interface DrawServiceDeps {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  dayContexts: DayContextRepository;
  settings: SettingsRepository;
  clock: Clock;
  ids: IdGenerator;
  random: RandomSource;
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
  async draw(date: string, options?: DrawOptions): Promise<DrawResult> {
    const plan = await this.deps.dayPlans.get(date);
    const context = (await this.deps.dayContexts.get(date)) ?? defaultDayContext(date);

    // FR-41：忙碌时段把当天窗口全占满时没有可安排的空档，今天不抽任务。
    const windows = freeWindows({ start: DAY_WINDOW_START, end: DAY_WINDOW_END }, context.busyBlocks);
    if (windows.length === 0) {
      return { entries: [], plan, reasons: { [date]: '当天没有空闲时段，今天不抽任务' } };
    }

    const settings = await this.deps.settings.get();
    const alreadyToday = new Set(plan.entries.map((entry) => entry.taskId));
    const candidates = (await this.listCandidates()).filter(
      (candidate) => !alreadyToday.has(candidate.task.id),
    );

    // FR-42：填了预估耗时的任务要能放进至少一条空闲缝隙；缝隙都很短时优先轻量。
    const windowMinutes = windows.map((window) => toMinutes(window.end) - toMinutes(window.start));
    const fitting = candidates.filter(
      (candidate) =>
        candidate.task.estimatedMinutes === null ||
        windowMinutes.some((minutes) => minutes >= (candidate.task.estimatedMinutes ?? 0)),
    );
    if (candidates.length > 0 && fitting.length === 0) {
      return { entries: [], plan, reasons: { [date]: '空闲缝隙放不下现有任务的预估耗时' } };
    }
    const fragmented = Math.max(...windowMinutes) < FRAGMENT_WINDOW_MINUTES;

    // FR-16：标签比例按当天日类型取（手动切换日类型同样生效）。
    const tagRatio = context.dayType === 'workday' ? settings.workdayTagRatio : settings.weekendTagRatio;
    const picked = selectDraw(fitting, options?.count ?? settings.drawCountMin, () => this.deps.random.next(), {
      tagRatio,
      fragmented,
    });

    const now = this.deps.clock.now().toISOString();
    const entries: TodayEntry[] = [];
    for (const [index, candidate] of picked.entries()) {
      assertTransition(candidate.task.status, 'today');
      await this.deps.tasks.update(
        taskSchema.parse({ ...candidate.task, status: 'today', lastTouchedAt: now, updatedAt: now }),
      );
      entries.push(
        todayEntrySchema.parse({
          id: this.deps.ids.next(),
          date,
          taskId: candidate.task.id,
          source: 'draw',
          order: index,
          recommendedSlot: null,
          completedAt: null,
          createdAt: now,
        }),
      );
    }

    const nextPlan: DayPlan = { date, entries: [...plan.entries, ...entries] };
    if (entries.length > 0) {
      await this.deps.dayPlans.save(nextPlan);
    }
    return { entries, plan: nextPlan, reasons: {} };
  }

  /** FR-14 配套：手动把库里的一条任务放进今日列表。 */
  async drawSpecific(date: string, taskId: string): Promise<TodayEntry> {
    const task = await this.deps.tasks.get(taskId);
    if (task === null) {
      throw new NotFoundError(`任务 ${taskId}`);
    }
    if (!isDrawable(task)) {
      throw new ConflictError('只能从在库的弹性任务里挑');
    }

    const plan = await this.deps.dayPlans.get(date);
    if (plan.entries.some((entry) => entry.taskId === taskId)) {
      throw new ConflictError('这条任务已经在今日列表里');
    }

    const now = this.deps.clock.now().toISOString();
    assertTransition(task.status, 'today');
    await this.deps.tasks.update(
      taskSchema.parse({ ...task, status: 'today', lastTouchedAt: now, updatedAt: now }),
    );

    const entry = todayEntrySchema.parse({
      id: this.deps.ids.next(),
      date,
      taskId,
      source: 'manual',
      order: plan.entries.length,
      recommendedSlot: null,
      completedAt: null,
      createdAt: now,
    });
    await this.deps.dayPlans.save({ date, entries: [...plan.entries, entry] });
    return entry;
  }
}
