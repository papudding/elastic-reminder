import { describe, expect, it } from 'vitest';
import type { BusyBlock, DayContext, Task } from '@elastic-reminder/domain';
import { isBusyBlockEnded, splitEndedBlocks, upcomingRows, type EndedClock } from '../src/app/ended';

const TODAY = '2026-12-17';

function block(id: string, start: string, end: string, extra: Partial<BusyBlock> = {}): BusyBlock {
  return {
    id,
    start,
    end,
    label: `日程 ${id}`,
    note: '',
    remindMinutes: null,
    remindPaused: false,
    allDay: false,
    source: 'manual',
    ...extra,
  };
}

function clock(date: string, now = '22:31'): EndedClock {
  return { date, today: TODAY, now };
}

function context(date: string, blocks: BusyBlock[]): DayContext {
  return { date, dayType: 'workday', busyBlocks: blocks, cycleOverride: null };
}

function due(title: string, date: string, time: string | null = null): Pick<Task, 'title' | 'dueDate' | 'dueTime'> {
  return { title, dueDate: date, dueTime: time };
}

describe('已结束的日程', () => {
  it('今天的日程过了结束时间就算结束', () => {
    expect(isBusyBlockEnded(block('a', '09:30', '12:00'), clock(TODAY))).toBe(true);
  });

  it('结束时间正好等于现在也算结束', () => {
    expect(isBusyBlockEnded(block('a', '09:30', '22:31'), clock(TODAY))).toBe(true);
  });

  it('还没到结束时间的不算结束', () => {
    expect(isBusyBlockEnded(block('a', '21:00', '22:32'), clock(TODAY))).toBe(false);
  });

  it('以后的日子不按现在判', () => {
    expect(isBusyBlockEnded(block('a', '09:30', '12:00'), clock('2026-12-18'))).toBe(false);
  });

  it('翻到过去的日期时照常显示，不按现在判', () => {
    expect(isBusyBlockEnded(block('a', '09:30', '12:00'), clock('2026-12-16'))).toBe(false);
  });

  it('全天日程当天不会提前消失', () => {
    const allDay = block('a', '00:00', '23:59', { allDay: true });
    expect(isBusyBlockEnded(allDay, clock(TODAY))).toBe(false);
  });

  it('拆分时保持原来的顺序', () => {
    const blocks = [block('a', '08:00', '09:00'), block('b', '10:00', '11:00'), block('c', '18:00', '19:00')];
    const { active, ended } = splitEndedBlocks(blocks, clock(TODAY, '10:30'));
    expect(ended.map((item) => item.id)).toEqual(['a']);
    expect(active.map((item) => item.id)).toEqual(['b', 'c']);
  });
});

describe('接下来 7 天', () => {
  it('今天只剩已结束的日程时，这一行不出现', () => {
    const rows = upcomingRows([context(TODAY, [block('a', '09:30', '12:00')])], [], clock(TODAY));
    expect(rows).toEqual([]);
  });

  it('今天这一行只列还没结束的日程', () => {
    const rows = upcomingRows(
      [context(TODAY, [block('a', '09:30', '12:00'), block('b', '20:00', '23:00')])],
      [],
      clock(TODAY),
    );
    expect(rows.map((row) => row.date)).toEqual([TODAY]);
    expect(rows[0]?.blocks.map((item) => item.id)).toEqual(['b']);
  });

  it('今天没有剩余的日程但有约期时，这一行保留', () => {
    const rows = upcomingRows(
      [context(TODAY, [block('a', '09:30', '12:00')])],
      [due('向苏总汇报', TODAY)],
      clock(TODAY),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.blocks).toEqual([]);
    expect(rows[0]?.due.map((task) => task.title)).toEqual(['向苏总汇报']);
  });

  it('以后的日子不受现在的时刻影响', () => {
    const rows = upcomingRows([context('2026-12-18', [block('a', '09:30', '12:00')])], [], clock(TODAY));
    expect(rows[0]?.blocks.map((item) => item.id)).toEqual(['a']);
  });

  it('完全没安排的日子不出现', () => {
    expect(upcomingRows([context('2026-12-18', [])], [], clock(TODAY))).toEqual([]);
  });
});
