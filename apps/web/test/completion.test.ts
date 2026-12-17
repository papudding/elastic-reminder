import { describe, expect, it } from 'vitest';
import { canUndoCompletion, completeMode } from '../src/app/completion';

describe('canUndoCompletion', () => {
  it('固定项打卡可以撤销', () => {
    expect(canUndoCompletion('routine')).toBe(true);
  });

  it('弹性任务完成后不给撤销', () => {
    expect(canUndoCompletion('draw')).toBe(false);
    expect(canUndoCompletion('manual')).toBe(false);
  });
});

describe('completeMode', () => {
  it('进度满直接完成', () => {
    expect(completeMode(100, 0, 0)).toBe('direct');
  });

  it('进度未满且没有子任务，先确认再补满', () => {
    expect(completeMode(40, 0, 0)).toBe('confirm-fill');
    expect(completeMode(0, 0, 0)).toBe('confirm-fill');
  });

  it('有未勾完的子任务时挡住', () => {
    expect(completeMode(40, 2, 2)).toBe('blocked');
  });

  it('父进度停在 100 但还有未勾子任务，仍然挡住', () => {
    expect(completeMode(100, 1, 1)).toBe('blocked');
  });

  it('子任务全勾完、进度满时直接完成', () => {
    expect(completeMode(100, 2, 0)).toBe('direct');
  });

  it('子任务全勾完但进度没同步，不自动补满', () => {
    expect(completeMode(80, 2, 0)).toBe('blocked');
  });
});
