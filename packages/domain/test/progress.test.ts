import { describe, expect, it } from 'vitest';
import { clampProgress, deriveProgress, isProgressComplete } from '../src/rules/progress.js';
import { makeTask } from './helpers.js';

describe('clampProgress', () => {
  it('把进度限制在 0～100 的整数', () => {
    expect(clampProgress(-5)).toBe(0);
    expect(clampProgress(120)).toBe(100);
    expect(clampProgress(33.4)).toBe(33);
    expect(clampProgress(Number.NaN)).toBe(0);
  });
});

describe('isProgressComplete', () => {
  it('只有做满才算完成', () => {
    expect(isProgressComplete(100)).toBe(true);
    expect(isProgressComplete(99)).toBe(false);
  });
});

describe('deriveProgress', () => {
  it('按已完成子任务占比回写主任务进度', () => {
    const parent = makeTask({ id: 'parent' });
    const subtasks = [
      makeTask({ id: 's1', parentId: 'parent', status: 'done' }),
      makeTask({ id: 's2', parentId: 'parent', status: 'done' }),
      makeTask({ id: 's3', parentId: 'parent' }),
      makeTask({ id: 's4', parentId: 'parent' }),
    ];
    expect(deriveProgress(parent, subtasks)).toBe(50);
  });

  it('没有子任务时沿用手填进度', () => {
    expect(deriveProgress(makeTask({ progress: 40 }), [])).toBe(40);
  });

  it('已归档的子任务同样算作完成', () => {
    const parent = makeTask({ id: 'parent' });
    const subtasks = [
      makeTask({ id: 's1', parentId: 'parent', status: 'done' }),
      makeTask({ id: 's2', parentId: 'parent', status: 'archived' }),
    ];
    expect(deriveProgress(parent, subtasks)).toBe(100);
  });
});
