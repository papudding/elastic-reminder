import type { Task } from '../src/model/index.js';

const BASE_TIME = '2026-12-11T00:00:00.000Z';

export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    parentId: null,
    title: '示例任务',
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
    lastTouchedAt: BASE_TIME,
    lastRejectedAt: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    archivedAt: null,
    ...overrides,
  };
}

export const OVER_YEAR = '2025-12-01T00:00:00.000Z';
export const TWENTY_DAYS = '2026-11-21T00:00:00.000Z';
export const TEN_DAYS = '2026-12-01T00:00:00.000Z';

export function staleTask(id: string, lastTouchedAt: string, overrides: Partial<Task> = {}): Task {
  return makeTask({ id, title: id, kind: 'flexible', status: 'pool', lastTouchedAt, ...overrides });
}
