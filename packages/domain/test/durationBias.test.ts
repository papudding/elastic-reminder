import { describe, expect, it } from 'vitest';
import { todayEntrySchema, type DayPlan } from '../src/model/index.js';
import {
  applyBias,
  BIAS_MAX,
  BIAS_MIN,
  durationSamples,
  learnedBias,
  MIN_BIAS_SAMPLES,
} from '../src/rules/durationBias.js';

interface Seed {
  suggested: { start: string; end: string } | null;
  actual: { start: string; end: string } | null;
}

function planOf(date: string, seeds: Seed[]): DayPlan {
  return {
    date,
    entries: seeds.map((seed, index) =>
      todayEntrySchema.parse({
        id: `${date}-${index}`,
        date,
        taskId: 'task',
        source: 'draw',
        suggestedSlot: seed.suggested,
        recommendedSlot: seed.actual,
        createdAt: `${date}T00:00:00.000Z`,
      }),
    ),
  };
}

const slot = (start: string, end: string) => ({ start, end });

describe('durationSamples（FR-73 预估 vs 实际）', () => {
  it('排布给 15 分钟、用户改成 45 分钟，记一条 3 倍的偏差', () => {
    const plans = [planOf('2026-12-10', [{ suggested: slot('09:00', '09:15'), actual: slot('09:00', '09:45') }])];

    expect(durationSamples(plans)).toEqual([{ suggestedMinutes: 15, actualMinutes: 45, ratio: 3 }]);
  });

  it('自动排进去、用户没动过的时段不算调整', () => {
    const plans = [planOf('2026-12-10', [{ suggested: slot('09:00', '09:30'), actual: slot('09:00', '09:30') }])];

    expect(durationSamples(plans)).toEqual([]);
  });

  it('学出倍数之后新排的时段也不会再被当成一次调整（不自我强化）', () => {
    // 默认 15 分钟被校准成 30 分钟后，自动排的 suggested 与 recommended 一致。
    const plans = [planOf('2026-12-11', [{ suggested: slot('09:00', '09:30'), actual: slot('09:00', '09:30') }])];

    expect(durationSamples(plans)).toEqual([]);
  });

  it('差不到 10 分钟太小，不记样本', () => {
    const plans = [planOf('2026-12-10', [{ suggested: slot('09:00', '09:30'), actual: slot('09:00', '09:38') }])];

    expect(durationSamples(plans)).toEqual([]);
  });

  it('没有排布原值（老数据或手动加入）的条目跳过', () => {
    const plans = [
      planOf('2026-12-10', [{ suggested: null, actual: slot('09:00', '10:00') }]),
      planOf('2026-12-11', [{ suggested: slot('09:00', '09:15'), actual: null }]),
    ];

    expect(durationSamples(plans)).toEqual([]);
  });
});

describe('learnedBias（FR-73 学习整体偏差）', () => {
  const sample = (suggestedMinutes: number, actualMinutes: number) => ({
    suggestedMinutes,
    actualMinutes,
    ratio: actualMinutes / suggestedMinutes,
  });

  it('样本不足时老老实实用 1', () => {
    expect(learnedBias([])).toEqual({ ratio: 1, samples: 0 });
    expect(learnedBias([sample(15, 30), sample(15, 30)])).toEqual({ ratio: 1, samples: 2 });
    expect(MIN_BIAS_SAMPLES).toBe(3);
  });

  it('取中位数，抵住个别离谱的样本', () => {
    expect(learnedBias([sample(15, 30), sample(15, 30), sample(15, 90), sample(15, 22)]).ratio).toBe(2);
  });

  it('学出来的倍数夹在 0.5 到 2 倍之间', () => {
    expect(learnedBias([sample(15, 150), sample(15, 150), sample(15, 150)]).ratio).toBe(BIAS_MAX);
    expect(learnedBias([sample(60, 3), sample(60, 3), sample(60, 3)]).ratio).toBe(BIAS_MIN);
  });
});

describe('applyBias（FR-73 校准默认档位）', () => {
  it('按倍数缩放后取整到 5 分钟', () => {
    expect(applyBias(15, 1.5)).toBe(25);
    expect(applyBias(60, 0.5)).toBe(30);
    expect(applyBias(15, 0.5)).toBe(10);
  });

  it('再短也只给 5 分钟', () => {
    expect(applyBias(10, 0.3)).toBe(5);
  });
});
