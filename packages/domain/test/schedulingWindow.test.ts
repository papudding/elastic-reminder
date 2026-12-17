import { describe, expect, it } from 'vitest';
import {
  freeSchedulingWindows,
  schedulingWindow,
  slotFitsWindows,
  withLunchBreak,
  toMinutes,
} from '../src/rules/index.js';

describe('schedulingWindow', () => {
  it('工作日默认 09:00 到 17:00', () => {
    expect(schedulingWindow('workday')).toEqual({ start: '09:00', end: '17:00' });
  });

  it('周末默认 10:00 到 22:00', () => {
    expect(schedulingWindow('weekend')).toEqual({ start: '10:00', end: '22:00' });
  });

  it('起点、终点和午休都可以从设置里改', () => {
    const custom = {
      windowStartWorkday: '08:30',
      windowEndWorkday: '18:30',
      windowStartWeekend: '11:00',
      windowEndWeekend: '21:00',
      lunchStart: '12:30',
      lunchEnd: '13:30',
    };
    expect(schedulingWindow('workday', custom)).toEqual({ start: '08:30', end: '18:30' });
    expect(schedulingWindow('weekend', custom)).toEqual({ start: '11:00', end: '21:00' });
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

describe('freeSchedulingWindows', () => {
  const now = new Date('2026-12-14T08:00:00+08:00');

  it('扣掉午休与忙碌时段，只留下窗口内的空档', () => {
    const windows = freeSchedulingWindows({
      date: '2026-12-14',
      dayType: 'workday',
      busyBlocks: [
        { id: 'b1', start: '10:00', end: '11:00', label: '会', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' },
      ],
      now,
    });

    expect(windows).toEqual([
      { start: '09:00', end: '10:00' },
      { start: '11:00', end: '12:00' },
      { start: '14:00', end: '17:00' },
    ]);
  });

  it('今天起点不早于当前时间', () => {
    const windows = freeSchedulingWindows({
      date: '2026-12-14',
      dayType: 'workday',
      busyBlocks: [],
      now: new Date('2026-12-14T15:20:00+08:00'),
    });

    expect(windows).toEqual([{ start: '15:20', end: '17:00' }]);
  });

  it('已占用时段也扣掉', () => {
    const windows = freeSchedulingWindows({
      date: '2026-12-14',
      dayType: 'workday',
      busyBlocks: [],
      occupied: [{ start: '09:00', end: '09:30' }],
      now,
    });

    expect(windows[0]).toEqual({ start: '09:30', end: '12:00' });
  });

  it('周末起点取设置里的周末值', () => {
    const windows = freeSchedulingWindows({
      date: '2026-12-14',
      dayType: 'weekend',
      busyBlocks: [],
      now,
    });

    expect(windows[0]).toEqual({ start: '10:00', end: '12:00' });
  });

  it('全天日程不占排布时段', () => {
    const windows = freeSchedulingWindows({
      date: '2026-12-14',
      dayType: 'workday',
      busyBlocks: [
        { id: 'trip', start: '09:00', end: '22:00', label: '出差', note: '', remindMinutes: null, allDay: true, remindPaused: false, source: 'manual' },
      ],
      now,
    });

    expect(windows).toEqual([
      { start: '09:00', end: '12:00' },
      { start: '14:00', end: '17:00' },
    ]);
  });

  it('工作日终点取设置里的工作日值，周末终点取周末值', () => {
    const settings = {
      windowStartWorkday: '09:00',
      windowEndWorkday: '16:30',
      windowStartWeekend: '10:00',
      windowEndWeekend: '21:00',
      lunchStart: '12:00',
      lunchEnd: '14:00',
    };
    const common = { date: '2026-12-14', busyBlocks: [], now };

    expect(freeSchedulingWindows({ ...common, dayType: 'workday', settings }).at(-1)).toEqual({
      start: '14:00',
      end: '16:30',
    });
    expect(freeSchedulingWindows({ ...common, dayType: 'weekend', settings }).at(-1)).toEqual({
      start: '14:00',
      end: '21:00',
    });
  });
});

describe('slotFitsWindows', () => {
  const windows = [
    { start: '09:00', end: '10:00' },
    { start: '14:00', end: '18:00' },
  ];

  it('完整落在一条空档里才算合法', () => {
    expect(slotFitsWindows({ start: '09:00', end: '10:00' }, windows)).toBe(true);
    expect(slotFitsWindows({ start: '14:30', end: '15:30' }, windows)).toBe(true);
  });

  it('跨两条空档、压到午休或窗口外都不合法', () => {
    expect(slotFitsWindows({ start: '09:30', end: '14:30' }, windows)).toBe(false);
    expect(slotFitsWindows({ start: '13:00', end: '14:00' }, windows)).toBe(false);
    expect(slotFitsWindows({ start: '08:30', end: '09:30' }, windows)).toBe(false);
    expect(slotFitsWindows({ start: '17:30', end: '18:30' }, windows)).toBe(false);
  });
});
