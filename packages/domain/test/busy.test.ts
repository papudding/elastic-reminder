import { describe, expect, it } from 'vitest';
import type { BusyBlock } from '../src/model/index.js';
import { freeWindows, isSlotFree, toMinutes } from '../src/rules/busy.js';

function block(start: string, end: string): BusyBlock {
  return { id: `${start}-${end}`, start, end, label: '', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' as const };
}

describe('toMinutes', () => {
  it('把 HH:mm 换算成分钟数', () => {
    expect(toMinutes('00:00')).toBe(0);
    expect(toMinutes('09:30')).toBe(570);
    expect(toMinutes('23:59')).toBe(1439);
  });
});

describe('isSlotFree', () => {
  it('首尾相接不算冲突', () => {
    expect(isSlotFree({ start: '09:00', end: '10:00' }, [block('10:00', '11:00')])).toBe(true);
  });

  it('有重叠即不可用', () => {
    expect(isSlotFree({ start: '09:00', end: '10:00' }, [block('09:30', '10:30')])).toBe(false);
  });
});

describe('freeWindows', () => {
  it('从范围里扣掉忙碌时段', () => {
    expect(freeWindows({ start: '09:00', end: '12:00' }, [block('10:00', '11:00')])).toEqual([
      { start: '09:00', end: '10:00' },
      { start: '11:00', end: '12:00' },
    ]);
  });

  it('忙碌时段互相重叠时只扣一次', () => {
    const busy = [block('10:00', '11:00'), block('10:30', '11:30')];
    expect(freeWindows({ start: '09:00', end: '12:00' }, busy)).toEqual([
      { start: '09:00', end: '10:00' },
      { start: '11:30', end: '12:00' },
    ]);
  });

  it('范围被完全占满时没有空档', () => {
    expect(freeWindows({ start: '09:00', end: '12:00' }, [block('08:00', '13:00')])).toEqual([]);
  });
});
