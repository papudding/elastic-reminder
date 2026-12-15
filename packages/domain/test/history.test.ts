import { describe, expect, it } from 'vitest';
import { summarizeHistory, historyWindow } from '../src/rules/index.js';
import { makeTask } from './helpers.js';
import type { DayPlan, TodayEntry } from '../src/model/index.js';

function entry(overrides: Partial<TodayEntry> = {}): TodayEntry {
  return {
    id: 'e-1',
    date: '2026-12-11',
    taskId: 'task-1',
    source: 'draw',
    order: 0,
    recommendedSlot: null,
    suggestedSlot: null,
    slotIgnored: false,
    aiReason: '',
    completedAt: null,
    skippedAt: null,
    closedAt: null,
    createdAt: '2026-12-11T09:00:00.000Z',
    ...overrides,
  };
}

function plan(date: string, entries: TodayEntry[]): DayPlan {
  return { date, entries };
}

describe('historyWindow', () => {
  it('默认取含当天在内的 7 天', () => {
    expect(historyWindow('2026-12-11')).toEqual({ from: '2026-12-05', to: '2026-12-11' });
  });

  it('跨月与跨年都正确', () => {
    expect(historyWindow('2026-01-03')).toEqual({ from: '2025-12-28', to: '2026-01-03' });
  });
});

describe('summarizeHistory', () => {
  const tasks = [
    makeTask({ id: 'light-done', title: '回邮件', weight: 'light' }),
    makeTask({ id: 'heavy-open', title: '写季度总结', weight: 'heavy' }),
    makeTask({ id: 'manual-one', title: '手动放进去的', weight: 'medium' }),
    makeTask({ id: 'carry', title: '带进度回库的', weight: 'medium', progress: 40, status: 'pool', lastTouchedAt: '2026-12-10T10:00:00.000Z' }),
    makeTask({ id: 'old-carry', title: '很久以前的', weight: 'light', progress: 30, status: 'pool', lastTouchedAt: '2026-01-01T00:00:00.000Z' }),
  ];

  it('统计窗口内的抽取与完成，并按轻重分桶', () => {
    const plans = [
      plan('2026-12-10', [
        entry({ id: 'e-1', date: '2026-12-10', taskId: 'light-done', completedAt: '2026-12-10T12:00:00.000Z' }),
        entry({ id: 'e-2', date: '2026-12-10', taskId: 'heavy-open' }),
      ]),
      plan('2026-12-11', [entry({ id: 'e-3', taskId: 'manual-one', source: 'manual' })]),
      plan('2026-11-01', [entry({ id: 'e-old', date: '2026-11-01', taskId: 'light-done' })]),
    ];

    const summary = summarizeHistory(plans, tasks, '2026-12-05', '2026-12-11');

    expect(summary.drawnCount).toBe(2);
    expect(summary.completedCount).toBe(1);
    expect(summary.byWeight.light).toEqual({ drawn: 1, completed: 1 });
    expect(summary.byWeight.heavy).toEqual({ drawn: 1, completed: 0 });
    expect(summary.byWeight.medium).toEqual({ drawn: 0, completed: 0 });
  });

  it('固定项打卡不计入抽取与完成', () => {
    const plans = [
      plan('2026-12-11', [
        entry({ id: 'e-r', taskId: 'light-done', source: 'routine', completedAt: '2026-12-11T08:00:00.000Z' }),
      ]),
    ];

    const summary = summarizeHistory(plans, tasks, '2026-12-05', '2026-12-11');

    expect(summary.drawnCount).toBe(0);
    expect(summary.completedCount).toBe(0);
  });

  it('列出近期手动放进今日的任务', () => {
    const plans = [plan('2026-12-11', [entry({ id: 'e-m', taskId: 'manual-one', source: 'manual' })])];

    expect(summarizeHistory(plans, tasks, '2026-12-05', '2026-12-11').manualTitles).toEqual(['手动放进去的']);
  });

  it('列出窗口内带进度回库的任务，过期的不算', () => {
    const summary = summarizeHistory([], tasks, '2026-12-05', '2026-12-11');

    expect(summary.carryOverTitles).toEqual(['带进度回库的']);
  });

  it('没有数据时给出空摘要', () => {
    const summary = summarizeHistory([], [], '2026-12-05', '2026-12-11');

    expect(summary).toEqual({
      from: '2026-12-05',
      to: '2026-12-11',
      drawnCount: 0,
      completedCount: 0,
      byWeight: {
        light: { drawn: 0, completed: 0 },
        medium: { drawn: 0, completed: 0 },
        heavy: { drawn: 0, completed: 0 },
      },
      manualTitles: [],
      carryOverTitles: [],
    });
  });
});
