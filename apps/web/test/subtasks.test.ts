import { describe, expect, it } from 'vitest';
import type { Task } from '@elastic-reminder/domain';
import { canRemoveSubtask } from '../src/app/tasks';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'a',
    parentId: 'p',
    title: '子任务',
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

describe('canRemoveSubtask', () => {
  it('没动过、还在库的子任务可以撤销', () => {
    expect(canRemoveSubtask(makeTask())).toBe(true);
  });

  it('进度动过或状态已经不是在库的子任务不给撤销', () => {
    expect(canRemoveSubtask(makeTask({ progress: 40 }))).toBe(false);
    expect(canRemoveSubtask(makeTask({ status: 'today' }))).toBe(false);
    expect(canRemoveSubtask(makeTask({ status: 'done' }))).toBe(false);
  });

  it('主任务不能走撤销拆分', () => {
    expect(canRemoveSubtask(makeTask({ parentId: null }))).toBe(false);
  });
});
