import { describe, expect, it } from 'vitest';
import type { Task } from '@elastic-reminder/domain';
import { matchesFilter } from '../src/app/tasks';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'a',
    parentId: null,
    title: '任务',
    note: '',
    kind: 'flexible',
    tags: [],
    weight: 'medium',
    progress: 0,
    status: 'pool',
    cycle: null,
    cycleWeekday: null,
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

const stale = new Set<string>();

describe('matchesFilter', () => {
  it('已归档筛选只留归档任务', () => {
    expect(matchesFilter(makeTask({ status: 'archived' }), 'archived', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'pool' }), 'archived', stale)).toBe(false);
    expect(matchesFilter(makeTask({ status: 'frozen' }), 'archived', stale)).toBe(false);
  });

  it('默认视图不含归档与冷冻', () => {
    expect(matchesFilter(makeTask({ status: 'pool' }), 'all', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'today' }), 'all', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'archived' }), 'all', stale)).toBe(false);
    expect(matchesFilter(makeTask({ status: 'frozen' }), 'all', stale)).toBe(false);
  });

  it('轻量与冷冻筛选照旧', () => {
    expect(matchesFilter(makeTask({ weight: 'light' }), 'light', stale)).toBe(true);
    expect(matchesFilter(makeTask({ weight: 'medium' }), 'light', stale)).toBe(false);
    expect(matchesFilter(makeTask({ status: 'frozen' }), 'frozen', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'pool' }), 'frozen', stale)).toBe(false);
  });
});
