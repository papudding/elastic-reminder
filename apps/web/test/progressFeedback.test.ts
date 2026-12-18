import { describe, expect, it } from 'vitest';
import { clampProgress, progressToast, saveFailureMessage } from '../src/app/progressFeedback';

describe('进度反馈', () => {
  it('夹在 0–100', () => {
    expect(clampProgress(95, 10)).toBe(100);
    expect(clampProgress(5, -10)).toBe(0);
    expect(clampProgress(40, 10)).toBe(50);
  });

  it('正负号跟 delta 走', () => {
    expect(progressToast(10)).toEqual({ text: '已 +10', actionLabel: '撤销' });
    expect(progressToast(-10)).toEqual({ text: '已 −10', actionLabel: '撤销' });
  });

  it('没存上的文案带增量', () => {
    expect(saveFailureMessage(10)).toBe('存不了：+10 只在本机这次会话里生效。');
  });

  it('补写失败没有增量时不说 −0', () => {
    expect(saveFailureMessage(0)).toBe('存不了：这次改动只在本机这次会话里生效。');
  });
});
