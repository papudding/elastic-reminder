import { describe, expect, it } from 'vitest';
import type { TaskWeight } from '../src/model/index.js';
import { collectCandidates, selectDraw } from '../src/rules/index.js';
import { makeTask } from './helpers.js';

function candidate(id: string, weight: 'light' | 'heavy') {
  return { task: makeTask({ id, weight }), parent: null, stepIndex: null };
}

function tagged(id: string, tags: string[], weight: TaskWeight = 'medium') {
  return { task: makeTask({ id, tags, weight }), parent: null, stepIndex: null };
}

describe('selectDraw', () => {
  it('有约期的任务优先抽出来', () => {
    const due = { task: makeTask({ id: 'due', weight: 'medium', dueDate: '2026-12-15' }), parent: null, stepIndex: null };
    const plain = { task: makeTask({ id: 'plain', weight: 'medium' }), parent: null, stepIndex: null };
    const picked = selectDraw([plain, due], 1, () => 0);
    expect(picked.map((item) => item.task.id)).toEqual(['due']);
  });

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

describe('selectDraw 标签比例（FR-16）', () => {
  const ratio = { work: 0.7, personal: 0.3 };

  it('按四舍五入的配额抽取：3 条七成工作 → 2 工作 1 个人', () => {
    const candidates = [
      tagged('p1', ['personal']),
      tagged('p2', ['personal']),
      tagged('p3', ['personal']),
      tagged('w1', ['work']),
      tagged('w2', ['work']),
      tagged('w3', ['work']),
    ];
    const picked = selectDraw(candidates, 3, () => 0, { tagRatio: ratio });
    expect(picked).toHaveLength(3);
    expect(picked.filter((item) => item.task.tags.includes('work'))).toHaveLength(2);
    expect(picked.filter((item) => item.task.tags.includes('personal'))).toHaveLength(1);
  });

  it('某类任务不够时用其余任务补齐总数', () => {
    const candidates = [
      tagged('w1', ['work']),
      tagged('p1', ['personal']),
      tagged('p2', ['personal']),
      tagged('p3', ['personal']),
    ];
    const picked = selectDraw(candidates, 3, () => 0, { tagRatio: ratio });
    expect(picked).toHaveLength(3);
    expect(picked.filter((item) => item.task.tags.includes('work'))).toHaveLength(1);
  });

  it('无标签任务只补剩余名额，不挤占配额', () => {
    const candidates = [tagged('w1', ['work']), tagged('u1', []), tagged('u2', [])];
    const picked = selectDraw(candidates, 2, () => 0, { tagRatio: { work: 1, personal: 0 } });
    expect(picked).toHaveLength(2);
    expect(picked.map((item) => item.task.id)).toContain('w1');
  });

  it('设了比例仍保证至少一条轻量任务', () => {
    const candidates = [
      tagged('w1', ['work'], 'heavy'),
      tagged('w2', ['work'], 'heavy'),
      tagged('l1', ['personal'], 'light'),
    ];
    const picked = selectDraw(candidates, 2, () => 0, { tagRatio: { work: 1, personal: 0 } });
    expect(picked.some((item) => item.task.weight === 'light')).toBe(true);
  });
});

describe('selectDraw 碎片时间（FR-42）', () => {
  it('碎片日优先轻量与中等，不抽硬骨头', () => {
    const candidates = [
      tagged('m', [], 'medium'),
      tagged('l', [], 'light'),
      tagged('h', [], 'heavy'),
    ];
    const picked = selectDraw(candidates, 2, () => 0, { fragmented: true });
    expect(picked.map((item) => item.task.id).sort()).toEqual(['l', 'm']);
  });

  it('非碎片日不按轻重排序（对照）', () => {
    const candidates = [
      tagged('m', [], 'medium'),
      tagged('l', [], 'light'),
      tagged('h', [], 'heavy'),
    ];
    const picked = selectDraw(candidates, 2, () => 0);
    expect(picked.map((item) => item.task.id)).toContain('h');
  });
});
