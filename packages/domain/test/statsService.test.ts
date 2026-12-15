import { describe, expect, it } from 'vitest';
import type { TodayEntry } from '../src/index.js';
import { createHarness } from './harness.js';
import { staleTask, TWENTY_DAYS } from './helpers.js';

const BASE = '2026-12-11T09:00:00.000Z';

function entry(overrides: Partial<TodayEntry> & { date: string; source: TodayEntry['source'] }): TodayEntry {
  return {
    id: `e-${overrides.date}-${overrides.source}-${Math.random().toString(16).slice(2)}`,
    taskId: 'task-x',
    order: 0,
    recommendedSlot: null,
    suggestedSlot: null,
    completedAt: null,
    skippedAt: null,
    closedAt: null,
    slotIgnored: false,
    aiReason: '',
    createdAt: BASE,
    ...overrides,
  };
}

describe('weeklyCompletion（FR-80）', () => {
  it('按周一归周，跨周分开统计', async () => {
    const harness = createHarness();
    await harness.dayPlans.save({
      date: '2026-12-11',
      entries: [entry({ date: '2026-12-11', source: 'draw' })],
    });
    await harness.dayPlans.save({
      date: '2026-12-14',
      entries: [entry({ date: '2026-12-14', source: 'draw' })],
    });

    const weeks = await harness.stats.weeklyCompletion('2026-12-01', '2026-12-31');

    expect(weeks.map((week) => week.weekStart)).toEqual(['2026-12-07', '2026-12-14']);
    expect(weeks.every((week) => week.drawnCount === 1)).toBe(true);
  });

  it('抽取数只统计抽取来源，完成数统计完成的弹性条目', async () => {
    const harness = createHarness();
    await harness.dayPlans.save({
      date: '2026-12-11',
      entries: [
        entry({ date: '2026-12-11', source: 'draw', completedAt: BASE }),
        entry({ date: '2026-12-11', source: 'draw' }),
        entry({ date: '2026-12-11', source: 'manual', completedAt: BASE }),
        entry({ date: '2026-12-11', source: 'routine', completedAt: BASE }),
        entry({ date: '2026-12-11', source: 'routine' }),
      ],
    });

    const [week] = await harness.stats.weeklyCompletion('2026-12-07', '2026-12-13');

    expect(week?.drawnCount).toBe(2);
    expect(week?.completedCount).toBe(2);
  });

  it('同一天多条累计，范围外不计', async () => {
    const harness = createHarness();
    await harness.dayPlans.save({
      date: '2026-12-10',
      entries: [
        entry({ date: '2026-12-10', source: 'draw' }),
        entry({ date: '2026-12-10', source: 'draw', completedAt: BASE }),
      ],
    });
    await harness.dayPlans.save({
      date: '2026-12-20',
      entries: [entry({ date: '2026-12-20', source: 'draw' })],
    });

    const weeks = await harness.stats.weeklyCompletion('2026-12-07', '2026-12-13');

    expect(weeks).toHaveLength(1);
    expect(weeks[0]?.drawnCount).toBe(2);
    expect(weeks[0]?.completedCount).toBe(1);
  });

  it('没有记录时返回空数组', async () => {
    const harness = createHarness();

    expect(await harness.stats.weeklyCompletion('2026-12-01', '2026-12-31')).toEqual([]);
  });
});
describe('poolHealth（FR-81）', () => {
  it('统计在库总数、滞留数与占比', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ staleRemindDays: 10 });
    await harness.tasks.insert(staleTask('a', TWENTY_DAYS));
    await harness.tasks.insert(staleTask('b', TWENTY_DAYS));
    await harness.tasks.insert(staleTask('c', '2026-12-10T00:00:00.000Z'));

    const health = await harness.stats.poolHealth();

    expect(health.totalCount).toBe(3);
    expect(health.staleCount).toBe(2);
    expect(health.staleRatio).toBeCloseTo(0.67, 2);
  });

  it('空库占比为 0', async () => {
    const harness = createHarness();

    expect(await harness.stats.poolHealth()).toEqual({ totalCount: 0, staleCount: 0, staleRatio: 0 });
  });
});
