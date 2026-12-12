import { DAY_WINDOW_END, DAY_WINDOW_START } from '../constants.js';
import { todayEntrySchema, type DayPlan } from '../model/index.js';
import type { DayContextRepository, DayPlanRepository, TaskRepository } from '../ports/index.js';
import {
  BIAS_WINDOW_DAYS,
  defaultDayContext,
  durationSamples,
  historyWindow,
  learnedBias,
  suggestSlots,
  toMinutes,
  type SchedulableItem,
} from '../rules/index.js';

export interface ScheduleServiceDeps {
  dayPlans: DayPlanRepository;
  dayContexts: DayContextRepository;
  tasks: TaskRepository;
}

/** FR-73 / FR-74：时段推荐排布。推荐只是建议，手动调整或忽略的条目不再重排。 */
export class ScheduleService {
  private readonly deps: ScheduleServiceDeps;

  constructor(deps: ScheduleServiceDeps) {
    this.deps = deps;
  }

  /** FR-73：近两周「预估 vs 实际」的整体偏差，设置页拿来显示，排布拿来做校准。 */
  async biasFor(date: string): Promise<{ ratio: number; samples: number }> {
    const { from } = historyWindow(date, BIAS_WINDOW_DAYS);
    const recentPlans = await this.deps.dayPlans.listRange(from, date);
    return learnedBias(durationSamples(recentPlans));
  }

  async recommendSlots(date: string): Promise<DayPlan> {
    const plan = await this.deps.dayPlans.get(date);
    const context = (await this.deps.dayContexts.get(date)) ?? defaultDayContext(date);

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
      pending.push({
        taskId: task.id,
        source: entry.source,
        weight: task.weight,
        estimatedMinutes: task.estimatedMinutes,
        // 固定项自己带时间点，排布时钉住不动。
        fixedStart: task.kind === 'routine' && task.fixedTime !== null ? toMinutes(task.fixedTime) : null,
      });
    }
    if (pending.length === 0) {
      return plan;
    }

    // FR-73：先看近两周用户把时长改成了多少，再决定没填预估的任务给多久。
    const { ratio } = await this.biasFor(date);

    const suggestions = suggestSlots(
      pending,
      occupied,
      context.busyBlocks,
      {
        start: DAY_WINDOW_START,
        end: DAY_WINDOW_END,
      },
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