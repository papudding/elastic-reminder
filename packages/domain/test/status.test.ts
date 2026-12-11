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

  it('拒绝跳过今日直接完成、完成后回库等流转', () => {
    expect(canTransition('pool', 'done')).toBe(false);
    expect(canTransition('today', 'archived')).toBe(false);
    expect(canTransition('done', 'pool')).toBe(false);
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
