import { z } from 'zod';
import type { DayPlan, Task } from '../model/index.js';

/** FR-71：默认看近 90 天，样本至少 3 次，完成率低于 50% 才提醒避开。 */
export const RHYTHM_WINDOW_DAYS = 90;
export const RHYTHM_MIN_SAMPLES = 3;
export const RHYTHM_AVOID_THRESHOLD = 0.5;
export const RHYTHM_MAX_HINTS = 5;

export type Period = 'morning' | 'afternoon' | 'evening';

export interface RhythmHint {
  weekday: number;
  weekdayLabel: string;
  period: Period;
  periodLabel: string;
  tag: string;
  tagLabel: string;
  drawn: number;
  completed: number;
  rate: number;
}

export const rhythmHintSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  weekdayLabel: z.string().min(1),
  period: z.enum(['morning', 'afternoon', 'evening']),
  periodLabel: z.string().min(1),
  tag: z.string().min(1),
  tagLabel: z.string().min(1),
  drawn: z.number().int().min(0),
  completed: z.number().int().min(0),
  rate: z.number().min(0).max(1),
});

const WEEKDAY_LABEL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const PERIOD_LABEL: Record<Period, string> = { morning: '上午', afternoon: '下午', evening: '晚上' };
const TAG_LABEL: Record<string, string> = { work: '工作', personal: '个人', none: '未打标签' };

function periodOf(start: string): Period {
  const hour = Number(start.slice(0, 2));
  if (hour < 12) {
    return 'morning';
  }
  return hour < 18 ? 'afternoon' : 'evening';
}

function tagOf(task: Task): string {
  const tag = task.tags.find((item) => item === 'work' || item === 'personal');
  return tag ?? 'none';
}

export interface RhythmOptions {
  today: string;
  windowDays?: number;
  minSamples?: number;
  threshold?: number;
  maxHints?: number;
}

/**
 * FR-71：从历史里找「某天某时段某类任务总是完不成」。
 * 只统计排过建议时段的弹性条目（固定项不算），避免时区问题。
 */
export function summarizeRhythm(
  plans: readonly DayPlan[],
  tasks: readonly Task[],
  options: RhythmOptions,
): RhythmHint[] {
  const windowDays = options.windowDays ?? RHYTHM_WINDOW_DAYS;
  const minSamples = options.minSamples ?? RHYTHM_MIN_SAMPLES;
  const threshold = options.threshold ?? RHYTHM_AVOID_THRESHOLD;
  const maxHints = options.maxHints ?? RHYTHM_MAX_HINTS;

  const end = new Date(`${options.today}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() - (windowDays - 1));
  const from = end.toISOString().slice(0, 10);

  const byId = new Map(tasks.map((task) => [task.id, task]));
  const buckets = new Map<string, { weekday: number; period: Period; tag: string; drawn: number; completed: number }>();

  for (const plan of plans) {
    if (plan.date < from || plan.date > options.today) {
      continue;
    }
    const weekday = new Date(`${plan.date}T00:00:00.000Z`).getUTCDay();
    for (const item of plan.entries) {
      if (item.source === 'routine' || item.recommendedSlot === null) {
        continue;
      }
      const task = byId.get(item.taskId);
      if (task === undefined) {
        continue;
      }
      const period = periodOf(item.recommendedSlot.start);
      const tag = tagOf(task);
      const key = `${weekday}|${period}|${tag}`;
      const bucket = buckets.get(key) ?? { weekday, period, tag, drawn: 0, completed: 0 };
      bucket.drawn += 1;
      if (item.completedAt !== null) {
        bucket.completed += 1;
      }
      buckets.set(key, bucket);
    }
  }

  return [...buckets.values()]
    .filter((bucket) => bucket.drawn >= minSamples && bucket.completed / bucket.drawn < threshold)
    .map((bucket) => ({
      weekday: bucket.weekday,
      weekdayLabel: WEEKDAY_LABEL[bucket.weekday] ?? '',
      period: bucket.period,
      periodLabel: PERIOD_LABEL[bucket.period],
      tag: bucket.tag,
      tagLabel: TAG_LABEL[bucket.tag] ?? bucket.tag,
      drawn: bucket.drawn,
      completed: bucket.completed,
      rate: bucket.completed / bucket.drawn,
    }))
    .sort((a, b) => a.rate - b.rate || b.drawn - a.drawn)
    .slice(0, maxHints);
}
