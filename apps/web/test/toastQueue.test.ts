import { describe, expect, it } from 'vitest';
import { dismissToast, emptyToastState, pushToast } from '../src/app/toastQueue';

describe('toast 队列', () => {
  it('放进来一条并带 id', () => {
    const next = pushToast(emptyToastState, { text: '已 +10', actionLabel: '撤销' }, 7);
    expect(next.current).toMatchObject({ id: 7, text: '已 +10', actionLabel: '撤销' });
  });

  it('同一时刻只保留最新一条', () => {
    const first = pushToast(emptyToastState, { text: '已 +10' }, 1);
    const second = pushToast(first, { text: '已 −10' }, 2);
    expect(second.current?.text).toBe('已 −10');
  });

  it('撤销回调跟着一起搬过去', () => {
    let called = 0;
    const next = pushToast(emptyToastState, { text: '已 +10', onAction: () => { called += 1; } }, 3);
    next.current?.onAction?.();
    expect(called).toBe(1);
  });

  it('id 对不上时不清当前 toast', () => {
    const shown = pushToast(emptyToastState, { text: '已 +10' }, 4);
    expect(dismissToast(shown, 5)).toBe(shown);
    expect(dismissToast(shown, 4).current).toBeNull();
  });
});
