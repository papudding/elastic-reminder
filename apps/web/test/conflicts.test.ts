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
  it('不挪到过去：起点夹到当前时间', () => {
    expect(nextFreeStart(30, [], { from: '11:36' })).toBe('11:36');
  });
  it('今天早些时候的空档不再算空档', () => {
    expect(nextFreeStart(30, [slot('07:00', '08:00')], { from: '11:36' })).toBe('11:36');
  });
  it('当前时间压在忙碌时段里，从它结束后开始找', () => {
    expect(nextFreeStart(30, [slot('11:00', '12:00')], { from: '11:36' })).toBe('12:00');
  });
  it('剩下的时间放不下就返回 null', () => {
    expect(nextFreeStart(120, [], { from: '20:30' })).toBeNull();
  });
  it('当前时间早于窗口起点时按窗口起点算', () => {
    expect(nextFreeStart(30, [], { from: '06:00' })).toBe('07:00');
  });
});
