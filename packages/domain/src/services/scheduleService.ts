import { todayEntrySchema, type DayContext, type DayPlan } from '../model/index.js';
import type {
  Clock,
  DayContextRepository,
  DayPlanRepository,
  SettingsRepository,
  TaskRepository,
} from '../ports/index.js';
import {
  BIAS_WINDOW_DAYS,
  defaultDayContext,
  durationSamples,
  effectiveSchedulingRange,
  historyWindow,
  learnedBias,
  schedulingWindow,
  suggestSlots,
  toMinutes,
  withLunchBreak,
  type SchedulableItem,
  type SchedulingSettings,
} from '../rules/index.js';

export interface ScheduleServiceDeps {
  dayPlans: DayPlanRepository;
  dayContexts: DayContextRepository;
  tasks: TaskRepository;
  settings: SettingsRepository;
  clock: Clock;
}

/** FR-73 / FR-74：时段推荐排布。推荐只是建议，手动调整或忽略的条目不再重排。 */
export class ScheduleService {
  private readonly deps: ScheduleServiceDeps;

  constructor(deps: ScheduleServiceDeps) {
    this.deps = deps;
  }

  /** FR-73：近两周「预估 vs 实际」的整体偏差，设置页拿来显示，排布拿来做校准。 */
  /** 日程变了以后重排：只撤没开始、没手改过的建议时段。 */
  private async clearUntouchedSlots(date: string, plan: DayPlan): Promise<DayPlan> {
    const entries = [];
    let changed = false;
    for (const entry of plan.entries) {
      if (entry.recommendedSlot === null || entry.slotIgnored || entry.completedAt !== null || entry.skippedAt !== null) {
        entries.push(entry);
        continue;
      }
      const task = await this.deps.tasks.get(entry.taskId);
      if (task !== null && (task.progress > 0 || (task.kind === 'routine' && task.fixedTime === null))) {
        // 固定项没设固定时间就不再占时段，下次重排把它清掉。
        if (task.kind === 'routine' && task.fixedTime === null) {
          entries.push({ ...entry, recommendedSlot: null });
          changed = true;
          continue;
        }
        entries.push(entry);
        continue;
      }
      entries.push({ ...entry, recommendedSlot: null });
      changed = true;
    }
    const next: DayPlan = { date, entries };
    if (changed) {
      await this.deps.dayPlans.save(next);
    }
    return next;
  }

  async biasFor(date: string): Promise<{ ratio: number; samples: number }> {
    const { from } = historyWindow(date, BIAS_WINDOW_DAYS);
    const recentPlans = await this.deps.dayPlans.listRange(from, date);
    return learnedBias(durationSamples(recentPlans));
  }

  /** 固定项改成「没固定时间」后，旧时段要随时清掉，不能等下一次重排。 */
  private async stripUntimedRoutineSlots(date: string, plan: DayPlan): Promise<DayPlan> {
    let changed = false;
    const entries = [];
    for (const entry of plan.entries) {
      if (entry.recommendedSlot === null) {
        entries.push(entry);
        continue;
      }
      const task = await this.deps.tasks.get(entry.taskId);
      if (task !== null && task.kind === 'routine' && task.fixedTime === null) {
        entries.push({ ...entry, recommendedSlot: null });
        changed = true;
        continue;
      }
      entries.push(entry);
    }
    const next: DayPlan = { date, entries };
    if (changed) {
      await this.deps.dayPlans.save(next);
    }
    return next;
  }

  /**
   * 自动排出来的时段如果压到午休或跑出排布窗口，说明设置已经变了（或 AI 当初排错），
   * 清掉后按当前设置重排。手动调整过的时段不动：suggestedSlot 对不上就视为用户改过。
   */
  private async clearInvalidAutoSlots(
    date: string,
    plan: DayPlan,
    context: DayContext,
    settings: SchedulingSettings,
  ): Promise<DayPlan> {
    const range = schedulingWindow(context.dayType, settings);
    const rangeStart = toMinutes(range.start);
    const rangeEnd = toMinutes(range.end);
    const lunchStart = toMinutes(settings.lunchStart);
    const lunchEnd = toMinutes(settings.lunchEnd);
    const busy = context.busyBlocks
      .filter((block) => !block.allDay)
      .map((block) => ({ start: toMinutes(block.start), end: toMinutes(block.end) }));
    const entries = [];
    let changed = false;
    for (const entry of plan.entries) {
      const slot = entry.recommendedSlot;
      if (slot === null || entry.completedAt !== null || entry.skippedAt !== null) {
        entries.push(entry);
        continue;
      }
      const task = await this.deps.tasks.get(entry.taskId);
      if (task === null || task.kind !== 'flexible') {
        entries.push(entry);
        continue;
      }
      const autoSlot =
        entry.suggestedSlot !== null &&
        entry.suggestedSlot.start === slot.start &&
        entry.suggestedSlot.end === slot.end;
      const aiSlot = entry.suggestedSlot === null && entry.aiReason !== '';
      if (!autoSlot && !aiSlot) {
        // 用户手动改过的时段保留，哪怕压在午休上。
        entries.push(entry);
        continue;
      }
      const start = toMinutes(slot.start);
      const end = toMinutes(slot.end);
      const others = plan.entries
        .filter(
          (other) =>
            other.id !== entry.id &&
            other.recommendedSlot !== null &&
            other.completedAt === null &&
            other.skippedAt === null,
        )
        .map((other) => ({
          start: toMinutes(other.recommendedSlot?.start ?? '00:00'),
          end: toMinutes(other.recommendedSlot?.end ?? '00:00'),
        }));
      const collides = [...busy, ...others].some((block) => start < block.end && block.start < end);
      const invalid =
        start >= end ||
        start < rangeStart ||
        end > rangeEnd ||
        (start < lunchEnd && lunchStart < end) ||
        collides;
      if (invalid) {
        entries.push({ ...entry, recommendedSlot: null });
        changed = true;
        continue;
      }
      entries.push(entry);
    }
    const next: DayPlan = { date, entries };
    if (changed) {
      await this.deps.dayPlans.save(next);
    }
    return next;
  }

  async recommendSlots(date: string, options: { replan?: boolean } = {}): Promise<DayPlan> {
    let plan = await this.deps.dayPlans.get(date);
    plan = await this.stripUntimedRoutineSlots(date, plan);
    const context = (await this.deps.dayContexts.get(date)) ?? defaultDayContext(date);
    const scheduling = await this.deps.settings.get();
    plan = await this.clearInvalidAutoSlots(date, plan, context, scheduling);
    if (options.replan === true) {
      plan = await this.clearUntouchedSlots(date, plan);
    }

    const pending: SchedulableItem[] = [];
    const occupied = plan.entries
      .filter((entry) => entry.recommendedSlot !== null)
      .map((entry) => entry.recommendedSlot as NonNullable<typeof entry.recommendedSlot>);

    for (const entry of plan.entries) {
      if (entry.completedAt !== null || entry.skippedAt !== null) {
        continue;
      }
      if (entry.recommendedSlot !== null || entry.slotIgnored) {
        continue;
      }
      const task = await this.deps.tasks.get(entry.taskId);
      if (task === null) {
        continue;
      }
      // 固定项只有写了固定时间才占位；没写的归到「今天之内」，不排时间。
      if (task.kind === 'routine' && task.fixedTime === null) {
        continue;
      }
      pending.push({
        taskId: task.id,
        source: entry.source,
        weight: task.weight,
        estimatedMinutes: task.estimatedMinutes,
        // 固定项自己带时间点，排布时钉住不动。
        fixedStart: task.kind === 'routine' && task.fixedTime !== null ? toMinutes(task.fixedTime) : null,
        // 约期越近越先排（规则层排序用）。
        dueDate: task.dueDate ?? null,
      });
    }
    if (pending.length === 0) {
      return plan;
    }

    // FR-73：先看近两周用户把时长改成了多少，再决定没填预估的任务给多久。
    const { ratio } = await this.biasFor(date);

    // 窗口起点与午休都可配置（设置 → 排布窗口）。
    const range = effectiveSchedulingRange(
      date,
      schedulingWindow(context.dayType, scheduling),
      this.deps.clock.now(),
    );
    const suggestions = suggestSlots(
      pending,
      occupied,
      withLunchBreak(context.busyBlocks, scheduling),
      range,
      { bias: ratio },
    );
    if (suggestions.length === 0) {
      return plan;
    }

    const byTaskId = new Map(suggestions.map((item) => [item.taskId, item.slot]));
    const entries = plan.entries.map((entry) => {
      const slot = byTaskId.get(entry.taskId);
      return slot === undefined
        ? entry
        : todayEntrySchema.parse({ ...entry, recommendedSlot: slot, suggestedSlot: slot });
    });
    const next: DayPlan = { date, entries };
    await this.deps.dayPlans.save(next);
    return next;
  }
}
