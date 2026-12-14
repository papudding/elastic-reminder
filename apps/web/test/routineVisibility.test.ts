import { describe, expect, it } from 'vitest';
import type { DayContext, Task } from '@elastic-reminder/domain';
import { isRoutineTaskActive } from '../src/app/routineVisibility';

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: 'r1',
    parentId: null,
    title: '报餐',
    note: '',
    kind: 'routine',
    tags: [],
    weight: 'medium',
    progress: 0,
    status: 'pool',
    cycle: 'weekly',
    cycleWeekday: 0,
    estimatedMinutes: null,
    fixedTime: null,
    order: 0,
    lastTouchedAt: '2026-12-11T00:00:00.000Z',
    lastRejectedAt: null,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function context(date: string): DayContext {
  return { date, dayType: 'workday', busyBlocks: [], cycleOverride: null };
}

describe('isRoutineTaskActive', () => {
  it('每周多选周几时按数组投放，而不是只看旧的单周几', () => {
    const task = makeTask({ cycleWeekday: 0, cycleWeekdays: [0, 1, 2, 3, 4] });
    expect(isRoutineTaskActive(task, '2026-12-14', context('2026-12-14'))).toBe(true);
  });

  it('没有多选数组时退回使用旧的单周几', () => {
    const task = makeTask({ cycleWeekday: 3, cycleWeekdays: undefined });
    expect(isRoutineTaskActive(task, '2026-12-16', context('2026-12-16'))).toBe(true);
    expect(isRoutineTaskActive(task, '2026-12-17', context('2026-12-17'))).toBe(false);
  });
});
