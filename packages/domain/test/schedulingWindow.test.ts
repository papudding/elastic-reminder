import { describe, expect, it } from 'vitest';
import { schedulingWindow, withLunchBreak, toMinutes } from '../src/rules/index.js';

describe('schedulingWindow', () => {
  it('工作日从 09:00 开始', () => {
    expect(schedulingWindow('workday')).toEqual({ start: '09:00', end: '22:00' });
  });

  it('周末从 10:00 开始', () => {
    expect(schedulingWindow('weekend')).toEqual({ start: '10:00', end: '22:00' });
  });

  it('起点和午休都可以从设置里改', () => {
    const custom = { windowStartWorkday: '08:30', windowStartWeekend: '11:00', lunchStart: '12:30', lunchEnd: '13:30' };
    expect(schedulingWindow('workday', custom)).toEqual({ start: '08:30', end: '22:00' });
    expect(schedulingWindow('weekend', custom)).toEqual({ start: '11:00', end: '22:00' });
    const lunch = withLunchBreak([], custom).find((block) => block.id === 'auto-lunch');
    expect([lunch!.start, lunch!.end]).toEqual(['12:30', '13:30']);
  });
});

describe('withLunchBreak', () => {
  it('每天追加 12:00–14:00 午休，原来的忙碌时段保留', () => {
    const blocks = withLunchBreak([
      { id: 'b1', start: '10:00', end: '11:00', label: '会', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' },
    ]);
    expect(blocks).toHaveLength(2);
    const lunch = blocks.find((block) => block.id === 'auto-lunch');
    expect(toMinutes(lunch!.start)).toBe(12 * 60);
    expect(toMinutes(lunch!.end)).toBe(14 * 60);
  });

  it('没有忙碌时段时也有午休', () => {
    expect(withLunchBreak([]).map((block) => block.label)).toEqual(['午休']);
  });
});
