import { describe, expect, it } from 'vitest';
import { conflictIds, nextFreeStart } from '../src/app/conflicts';

const slot = (start: string, end: string) => ({ start, end });
const block = (id: string, start: string, end: string) =>
  ({ id, start, end, label: '', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' as const });

describe('冲突判定', () => {
  it('和忙碌时段重叠算冲突', () => {
    const ids = conflictIds([{ id: 'a', slot: slot('10:00', '10:30') }], [block('b1', '09:50', '10:10')]);
    expect([...ids]).toEqual(['a']);
  });

  it('两个约期任务时间重叠，两边都算冲突', () => {
    const ids = conflictIds(
      [{ id: 'a', slot: slot('11:00', '12:00') }, { id: 'b', slot: slot('11:30', '12:30') }],
      [],
    );
    expect(ids.has('a') && ids.has('b')).toBe(true);
  });

  it('首尾相接不算冲突', () => {
    const ids = conflictIds(
      [{ id: 'a', slot: slot('10:00', '11:00') }, { id: 'b', slot: slot('11:00', '12:00') }],
      [],
    );
    expect(ids.size).toBe(0);
  });
});

describe('找空档', () => {
  it('跳过忙碌时段，找第一个放得下的起点', () => {
    expect(nextFreeStart(30, [slot('07:00', '08:00'), slot('08:00', '09:10')])).toBe('09:10');
  });
  it('排不下返回 null', () => {
    expect(nextFreeStart(120, [slot('07:00', '21:00')])).toBeNull();
  });
});
