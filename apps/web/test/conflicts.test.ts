import { describe, expect, it } from 'vitest';
import { conflictIds, nextFreeStart, todayConflictIds, type ConflictCandidate } from '../src/app/conflicts';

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

describe('今日页冲突判定（只统计任务项）', () => {
  const candidate = (id: string, start: string, end: string, source: ConflictCandidate['source']): ConflictCandidate =>
    ({ id, slot: slot(start, end), source });
  const idsOf = (items: ConflictCandidate[], busyBlocks: ReturnType<typeof block>[]) =>
    [...todayConflictIds(items, busyBlocks)].sort();

  it('TC-01 任务项与忙碌时段重叠只报该任务', () => {
    const ids = idsOf([candidate('t1', '10:00', '11:00', 'draw')], [block('b1', '10:30', '11:30')]);
    expect(ids).toEqual(['t1']);
  });

  it('TC-02 任务项之间重叠两边都报，不依赖来源', () => {
    const ids = idsOf(
      [candidate('a', '10:00', '11:00', 'manual'), candidate('b', '10:30', '11:30', 'draw')],
      [],
    );
    expect(ids).toEqual(['a', 'b']);
  });

  it('TC-03 两个任务项首尾相接不算冲突', () => {
    const ids = idsOf(
      [candidate('a', '10:00', '11:00', 'draw'), candidate('b', '11:00', '12:00', 'draw')],
      [],
    );
    expect(ids).toEqual([]);
  });

  it('TC-04 固定项与忙碌时段重叠不计', () => {
    const ids = idsOf([candidate('r1', '10:00', '11:00', 'routine')], [block('b1', '10:00', '11:00')]);
    expect(ids).toEqual([]);
  });

  it('TC-05 两个固定项重叠不计', () => {
    const ids = idsOf(
      [candidate('r1', '10:00', '11:00', 'routine'), candidate('r2', '10:30', '11:30', 'routine')],
      [],
    );
    expect(ids).toEqual([]);
  });

  it('TC-06 任务项只与固定项重叠不算冲突（固定项不作冲突对方）', () => {
    const ids = idsOf(
      [candidate('t1', '10:00', '11:00', 'draw'), candidate('r1', '10:00', '11:00', 'routine')],
      [],
    );
    expect(ids).toEqual([]);
  });

  it('TC-07 任务项同时与忙碌时段和固定项重叠，只报任务不报固定项', () => {
    const ids = idsOf(
      [candidate('t1', '10:00', '11:00', 'draw'), candidate('r1', '09:30', '10:30', 'routine')],
      [block('b1', '10:30', '11:30')],
    );
    expect(ids).toEqual(['t1']);
  });

  it('TC-08 任务项无推荐时段不参与判定', () => {
    const ids = [...todayConflictIds([{ id: 't1', slot: null, source: 'draw' }], [block('b1', '10:00', '11:00')])];
    expect(ids).toEqual([]);
  });

  it('TC-09 同一任务命中多条忙碌时段和另一任务，去重后只出现一次', () => {
    const ids = idsOf(
      [candidate('a', '10:00', '11:00', 'draw'), candidate('b', '10:30', '11:30', 'manual')],
      [block('b1', '10:00', '10:45'), block('b2', '10:15', '11:00')],
    );
    expect(ids).toEqual(['a', 'b']);
    expect(new Set(ids).size).toBe(2);
  });

  it('TC-10 午休合并后的忙碌时段照常参与判定', () => {
    const ids = idsOf([candidate('t1', '12:30', '13:30', 'draw')], [block('lunch', '12:00', '14:00')]);
    expect(ids).toEqual(['t1']);
  });

  it('TC-11 全天忙碌时段按起止时刻照常参与判定', () => {
    const allDay = { ...block('b1', '00:00', '23:59'), allDay: true };
    const ids = idsOf([candidate('t1', '10:00', '11:00', 'draw')], [allDay]);
    expect(ids).toEqual(['t1']);
  });

  it('TC-12 任务项与忙碌时段完全重合属于严格相交', () => {
    const ids = idsOf([candidate('t1', '10:00', '11:00', 'draw')], [block('b1', '10:00', '11:00')]);
    expect(ids).toEqual(['t1']);
  });

  it('TC-13 未知来源不进入判定且不抛错', () => {
    const items = [{ id: 'x', slot: slot('10:00', '11:00'), source: 'other' }] as unknown as ConflictCandidate[];
    expect([...todayConflictIds(items, [])]).toEqual([]);
  });

  it('TC-14 空数组返回空集合', () => {
    expect([...todayConflictIds([], [])]).toEqual([]);
  });

  it('TC-15 不修改入参且返回新集合', () => {
    const items: ConflictCandidate[] = [{ id: 't1', slot: slot('10:00', '11:00'), source: 'draw' }];
    const busy = [block('b1', '10:00', '11:00')];
    Object.freeze(items[0]);
    Object.freeze(items[0]?.slot);
    Object.freeze(items);
    Object.freeze(busy[0]);
    Object.freeze(busy);
    const itemsBefore = JSON.stringify(items);
    const busyBefore = JSON.stringify(busy);
    const first = todayConflictIds(items, busy);
    const second = todayConflictIds(items, busy);
    expect(first).not.toBe(second);
    expect(JSON.stringify(items)).toBe(itemsBefore);
    expect(JSON.stringify(busy)).toBe(busyBefore);
  });

  it('TC-16 两个任务项完全重合都判冲突', () => {
    const ids = idsOf(
      [candidate('a', '10:00', '11:00', 'draw'), candidate('b', '10:00', '11:00', 'manual')],
      [],
    );
    expect(ids).toEqual(['a', 'b']);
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
