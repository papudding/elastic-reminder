import { describe, expect, it } from 'vitest';
import { planTick } from '../src/app/useReviewScheduler';

const ALL = ['09:00', '14:00', '17:00', '22:00'];

describe('planTick', () => {
  it('晚上才打开应用：不跑收官节点，但标记为已过', () => {
    expect(planTick('23:00', '23:00', ALL, [])).toEqual({ run: null, markRan: ALL });
  });

  it('打开期间到点：收官节点照常跑', () => {
    expect(planTick('22:01', '21:00', ALL, ['09:00', '14:00', '17:00'])).toEqual({
      run: '22:00',
      markRan: ALL,
    });
  });

  it('下午才打开应用：补触发最近一个非收官节点', () => {
    expect(planTick('14:30', '14:30', ALL, [])).toEqual({ run: '14:00', markRan: ['09:00', '14:00'] });
  });

  it('没有到期节点时不动作', () => {
    expect(planTick('08:00', '08:00', ALL, [])).toEqual({ run: null, markRan: [] });
  });

  it('已执行过的节点不再跑', () => {
    expect(planTick('23:00', '23:00', ALL, ALL)).toEqual({ run: null, markRan: [] });
  });
});
