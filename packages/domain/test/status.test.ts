import { describe, expect, it } from 'vitest';
import { InvalidTransitionError } from '../src/errors.js';
import { assertTransition, canTransition } from '../src/rules/status.js';

describe('canTransition', () => {
  it('允许 PRD 3.3 列出的流转', () => {
    expect(canTransition('pool', 'today')).toBe(true);
    expect(canTransition('today', 'pool')).toBe(true);
    expect(canTransition('today', 'done')).toBe(true);
    expect(canTransition('done', 'archived')).toBe(true);
    expect(canTransition('pool', 'archived')).toBe(true);
    expect(canTransition('pool', 'frozen')).toBe(true);
  });

  it('拒绝跳过今日直接完成、今日直接归档等流转', () => {
    expect(canTransition('pool', 'done')).toBe(false);
    expect(canTransition('today', 'archived')).toBe(false);
    expect(canTransition('frozen', 'today')).toBe(false);
  });

  it('允许撤销完成（NFR-04 进度变更可撤销）', () => {
    expect(canTransition('done', 'pool')).toBe(true);
  });

  it('同状态视为合法', () => {
    expect(canTransition('pool', 'pool')).toBe(true);
  });
});

describe('assertTransition', () => {
  it('非法流转抛 InvalidTransitionError', () => {
    expect(() => assertTransition('pool', 'done')).toThrow(InvalidTransitionError);
  });

  it('合法流转不抛错', () => {
    expect(() => assertTransition('pool', 'today')).not.toThrow();
  });
});
