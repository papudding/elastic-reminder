import { describe, expect, it } from 'vitest';
import { pickReplacement, QUICK_SWAP_DISTANCE } from '../src/app/quickSwap';
import type { Task } from '@elastic-reminder/domain';

function makeTask(id: string, title: string): Task {
  return {
    id,
    parentId: null,
    title,
    note: '',
    kind: 'flexible',
    tags: [],
    weight: 'light',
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
  };
}

describe('pickReplacement（FR-91 下滑换一条）', () => {
  it('跳过今日已在列表里的，取第一条能换的', () => {
    const candidates = [{ task: makeTask('a', '写报告') }, { task: makeTask('b', '回邮件') }];

    expect(pickReplacement(candidates, new Set(['a']))?.id).toBe('b');
  });

  it('没有可换的任务时返回 null', () => {
    const candidates = [{ task: makeTask('a', '写报告') }];

    expect(pickReplacement(candidates, new Set(['a']))).toBeNull();
    expect(pickReplacement([], new Set())).toBeNull();
  });

  it('阈值是个正常人能下拉到的距离', () => {
    expect(QUICK_SWAP_DISTANCE).toBeGreaterThan(30);
    expect(QUICK_SWAP_DISTANCE).toBeLessThanOrEqual(80);
  });
});
