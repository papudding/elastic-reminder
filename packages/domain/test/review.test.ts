import { describe, expect, it } from 'vitest';
import { dueReviewNode } from '../src/rules/index.js';

const ALL = ['09:00', '14:00', '17:00', '22:00'];

describe('dueReviewNode', () => {
  it('没有启用节点时返回 null', () => {
    expect(dueReviewNode('12:00', [], [])).toBeNull();
  });

  it('还没到点时返回 null', () => {
    expect(dueReviewNode('08:59', ALL, [])).toBeNull();
  });

  it('到点即触发（含整点）', () => {
    expect(dueReviewNode('09:00', ALL, [])).toBe('09:00');
  });

  it('多个节点过期时只触发最近一个', () => {
    expect(dueReviewNode('17:30', ALL, [])).toBe('17:00');
  });

  it('已执行过的节点不再触发', () => {
    expect(dueReviewNode('17:30', ALL, ['17:00'])).toBe('14:00');
    expect(dueReviewNode('23:00', ALL, ALL)).toBeNull();
  });

  it('未启用的节点不触发', () => {
    expect(dueReviewNode('14:30', ['09:00', '17:00'], [])).toBe('09:00');
  });
});