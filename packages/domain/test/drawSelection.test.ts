import { describe, expect, it } from 'vitest';
import { collectCandidates, selectDraw } from '../src/rules/index.js';
import { makeTask } from './helpers.js';

function candidate(id: string, weight: 'light' | 'heavy') {
  return { task: makeTask({ id, weight }), parent: null, stepIndex: null };
}

describe('selectDraw', () => {
  it('候选不足时全部抽走', () => {
    const picked = selectDraw([candidate('a', 'heavy')], 3, () => 0);
    expect(picked.map((item) => item.task.id)).toEqual(['a']);
  });

  it('存在轻量任务时必须抽到一条', () => {
    const candidates = [candidate('a', 'heavy'), candidate('b', 'heavy'), candidate('c', 'light')];
    const picked = selectDraw(candidates, 2, () => 0);
    expect(picked).toHaveLength(2);
    expect(picked.some((item) => item.task.weight === 'light')).toBe(true);
  });

  it('只抽一条时优先轻量任务', () => {
    const candidates = [candidate('a', 'heavy'), candidate('b', 'light')];
    const picked = selectDraw(candidates, 1, () => 0);
    expect(picked.map((item) => item.task.id)).toEqual(['b']);
  });

  it('没有轻量任务时照常抽取', () => {
    const candidates = [candidate('a', 'heavy'), candidate('b', 'heavy')];
    const picked = selectDraw(candidates, 2, () => 0);
    expect(picked).toHaveLength(2);
  });

  it('不重复抽同一个候选', () => {
    const candidates = [candidate('a', 'light'), candidate('b', 'heavy'), candidate('c', 'heavy')];
    const picked = selectDraw(candidates, 3, () => 0.5);
    expect(new Set(picked.map((item) => item.task.id)).size).toBe(3);
  });
});

describe('collectCandidates 与 selectDraw 组合', () => {
  it('固定项不进入候选', () => {
    const tasks = [
      makeTask({ id: 'r', kind: 'routine', cycle: 'daily' }),
      makeTask({ id: 'f', weight: 'light' }),
    ];
    const picked = selectDraw(collectCandidates(tasks, 'parent'), 2, () => 0);
    expect(picked.map((item) => item.task.id)).toEqual(['f']);
  });
});
