import { describe, expect, it } from 'vitest';
import { summarizeRhythm } from '../src/rules/index.js';
import { makeTask } from './helpers.js';
import type { DayPlan, TodayEntry } from '../src/model/index.js';

function entry(overrides: Partial<TodayEntry> = {}): TodayEntry {
  return {
    id: 'e-1',
    date: '2026-12-09',
    taskId: 'task-1',
    source: 'draw',
    order: 0,
    recommendedSlot: { start: '15:00', end: '16:00' },
    suggestedSlot: null,
    slotIgnored: false,
    aiReason: '',
    completedAt: null,
    skippedAt: null,
    closedAt: null,
    createdAt: '2026-12-09T09:00:00.000Z',
    ...overrides,
  };
}

function plan(date: string, entries: TodayEntry[]): DayPlan {
  return { date, entries };
}

const workTask = makeTask({ id: 'task-1', title: '写周报', tags: ['work'], weight: 'heavy' });
const personalTask = makeTask({ id: 'task-2', title: '锻炼', tags: ['personal'], weight: 'medium' });

describe('summarizeRhythm（FR-71）', () => {
  it('样本足够且完成率低时给出避开提醒', () => {
    // 2026-12-09 是周三，15:00 属下午
    const plans = [
      plan('2026-12-02', [entry({ id: 'a', date: '2026-12-02' })]),
      plan('2026-12-09', [
        entry({ id: 'b', date: '2026-12-09' }),
        entry({ id: 'c', date: '2026-12-09', completedAt: '2026-12-09T16:00:00.000Z' }),
      ]),
      plan('2026-12-16', [entry({ id: 'd', date: '2026-12-16' })]),
    ];

    const hints = summarizeRhythm(plans, [workTask], { today: '2026-12-16' });

    expect(hints).toHaveLength(1);
    expect(hints[0]).toMatchObject({
      weekday: 3,
      weekdayLabel: '周三',
      period: 'afternoon',
      periodLabel: '下午',
      tag: 'work',
      tagLabel: '工作',
      drawn: 4,
      completed: 1,
    });
    expect(hints[0]?.rate).toBeCloseTo(0.25);
  });

  it('样本不足不下结论', () => {
    const plans = [
      plan('2026-12-09', [entry({ id: 'a', date: '2026-12-09' })]),
      plan('2026-12-16', [entry({ id: 'b', date: '2026-12-16' })]),
    ];

    expect(summarizeRhythm(plans, [workTask], { today: '2026-12-16' })).toEqual([]);
  });

  it('完成率不低时不提醒', () => {
    const plans = ['2026-12-02', '2026-12-09', '2026-12-16'].map((date, index) =>
      plan(date, [entry({ id: `e-${index}`, date, completedAt: `${date}T16:00:00.000Z` })]),
    );

    expect(summarizeRhythm(plans, [workTask], { today: '2026-12-16' })).toEqual([]);
  });

  it('固定项与没有建议时段的条目不计入', () => {
    const plans = [
      plan('2026-12-02', [entry({ id: 'a', date: '2026-12-02', source: 'routine' })]),
      plan('2026-12-09', [entry({ id: 'b', date: '2026-12-09', recommendedSlot: null })]),
      plan('2026-12-16', [entry({ id: 'c', date: '2026-12-16', recommendedSlot: null })]),
    ];

    expect(summarizeRhythm(plans, [workTask], { today: '2026-12-16' })).toEqual([]);
  });

  it('窗口外的数据不计入', () => {
    const plans = [
      plan('2026-01-07', [entry({ id: 'a', date: '2026-01-07' })]),
      plan('2026-01-14', [entry({ id: 'b', date: '2026-01-14' })]),
      plan('2026-01-21', [entry({ id: 'c', date: '2026-01-21' })]),
    ];

    expect(summarizeRhythm(plans, [workTask], { today: '2026-12-16' })).toEqual([]);
  });

  it('按标签分开统计，只提醒最差的若干条', () => {
    const plans = ['2026-12-02', '2026-12-09', '2026-12-16'].flatMap((date, index) => [
      plan(date, [entry({ id: `w-${index}`, date, taskId: 'task-1' })]),
      plan(date, [
        entry({
          id: `p-${index}`,
          date,
          taskId: 'task-2',
          completedAt: `${date}T16:00:00.000Z`,
        }),
      ]),
    ]);

    const hints = summarizeRhythm(plans, [workTask, personalTask], { today: '2026-12-16' });

    expect(hints.map((hint) => hint.tag)).toEqual(['work']);
  });

  it('时段按建议时段的开始时间划分', () => {
    const plans = ['2026-12-02', '2026-12-09', '2026-12-16'].map((date, index) =>
      plan(date, [
        entry({
          id: `e-${index}`,
          date,
          recommendedSlot: { start: '20:00', end: '21:00' },
        }),
      ]),
    );

    const hints = summarizeRhythm(plans, [workTask], { today: '2026-12-16' });

    expect(hints[0]?.period).toBe('evening');
    expect(hints[0]?.periodLabel).toBe('晚上');
  });
});
