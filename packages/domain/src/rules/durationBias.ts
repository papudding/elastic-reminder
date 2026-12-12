import type { DayPlan, TimeSlot } from '../model/index.js';
import { toMinutes } from './busy.js';

/**
 * FR-73 习惯学习：用户把多少时长的任务改成多少，反映的是「预估 vs 实际」的整体偏差。
 * 这里只学一个全局倍数，不分任务类别；样本少或离谱都不动默认档位。
 */

/** 学倍数用的回溯天数。 */
export const BIAS_WINDOW_DAYS = 14;
/** 少于这么多条调整就当作没学到。 */
export const MIN_BIAS_SAMPLES = 3;
/** 改不到 10 分钟不算一次有意义的调整。 */
export const BIAS_MIN_GAP_MINUTES = 10;
export const BIAS_MIN = 0.5;
export const BIAS_MAX = 2;

export interface DurationSample {
  /** 排布时的建议时长：用户填过预估就用预估，否则按轻重默认。 */
  suggestedMinutes: number;
  /** 用户最后留在卡片上的时段时长。 */
  actualMinutes: number;
  ratio: number;
}

function slotMinutes(slot: TimeSlot): number {
  return toMinutes(slot.end) - toMinutes(slot.start);
}

/**
 * 只认「排布当时给的时段」和「现在卡片上的时段」都存在、且差得够多的条目。
 * 这样自动排进去、用户没动过的时段不会被当成一次调整，学出来的倍数不会自我强化。
 */
export function durationSamples(plans: readonly DayPlan[]): DurationSample[] {
  const samples: DurationSample[] = [];
  for (const plan of plans) {
    for (const entry of plan.entries) {
      if (entry.suggestedSlot === null || entry.recommendedSlot === null) {
        continue;
      }
      const suggested = slotMinutes(entry.suggestedSlot);
      const actual = slotMinutes(entry.recommendedSlot);
      if (suggested <= 0 || actual <= 0) {
        continue;
      }
      if (Math.abs(actual - suggested) < BIAS_MIN_GAP_MINUTES) {
        continue;
      }
      samples.push({ suggestedMinutes: suggested, actualMinutes: actual, ratio: actual / suggested });
    }
  }
  return samples;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 1;
  }
  return ((sorted[middle - 1] ?? 1) + (sorted[middle] ?? 1)) / 2;
}

export function learnedBias(samples: readonly DurationSample[]): { ratio: number; samples: number } {
  if (samples.length < MIN_BIAS_SAMPLES) {
    return { ratio: 1, samples: samples.length };
  }
  const ratio = Math.min(BIAS_MAX, Math.max(BIAS_MIN, Math.round(median(samples.map((s) => s.ratio)) * 100) / 100));
  return { ratio, samples: samples.length };
}

/** 把默认档位乘上学到的倍数，取整到 5 分钟，最短 5 分钟。 */
export function applyBias(minutes: number, ratio: number): number {
  const scaled = minutes * Math.min(BIAS_MAX, Math.max(BIAS_MIN, ratio));
  return Math.max(5, Math.round(scaled / 5) * 5);
}
