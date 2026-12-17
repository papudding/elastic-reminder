import { describe, expect, it } from 'vitest';
import { canUndoCompletion } from '../src/app/completion';

describe('canUndoCompletion', () => {
  it('固定项打卡可以撤销', () => {
    expect(canUndoCompletion('routine')).toBe(true);
  });

  it('弹性任务完成后不给撤销', () => {
    expect(canUndoCompletion('draw')).toBe(false);
    expect(canUndoCompletion('manual')).toBe(false);
  });
});
