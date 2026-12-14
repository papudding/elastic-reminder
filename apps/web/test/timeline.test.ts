import { describe, expect, it } from 'vitest';
import type { BusyBlock } from '@elastic-reminder/domain';
import { buildTimeline, focusScrollTop, packPointEntries, type TimelineEntry } from '../src/app/timeline';

function entry(id: string, start: string | null, end: string | null, tone: 'routine' | 'task' = 'task'): TimelineEntry {
  return {
    id,
    title: `任务 ${id}`,
    slot: start === null || end === null ? null : { start, end },
    tone,
  };
}

function busy(id: string, start: string, end: string): BusyBlock {
  return { id, start, end, label: '会议', note: '', remindMinutes: null, remindPaused: false, allDay: false, source: 'manual' };
}

describe('时间点', () => {
  it('固定项画成点：矮块、不分道', () => {
    const layout = buildTimeline(
      [
        { id: 'a', title: '喝水', slot: { start: '10:00', end: '10:30' }, tone: 'routine', point: true },
        { id: 'b', title: '写报告', slot: { start: '10:00', end: '10:30' }, tone: 'task' },
      ],
      [],
    );
    const point = layout.blocks.find((block) => block.id === 'a');
    const task = layout.blocks.find((block) => block.id === 'b');
    expect(point?.point).toBe(true);
    expect(point?.height).toBe(20);
    expect(point?.lanes).toBe(1);
    expect(task?.point).toBe(false);
  });
});

describe('聚焦滚动', () => {
  it('把当前时刻滚到视口正中', () => {
    expect(focusScrollTop(300, 336, 800)).toBe(132);
  });

  it('靠近顶部或底部时收在可滚动范围里', () => {
    expect(focusScrollTop(50, 336, 800)).toBe(0);
    expect(focusScrollTop(700, 336, 800)).toBe(464);
  });
});

describe('buildTimeline', () => {
  it('没有条目时用 07:00–18:00 的默认窗口', () => {
    const layout = buildTimeline([], []);

    expect(layout.startMinute).toBe(7 * 60);
    expect(layout.endMinute).toBe(18 * 60);
    expect(layout.hours).toHaveLength(12);
    expect(layout.totalHeight).toBe(11 * 56);
  });

  it('任务排到 18 点之后时窗口跟着延长', () => {
    const layout = buildTimeline([entry('a', '19:30', '20:10')], []);

    expect(layout.endMinute).toBe(21 * 60);
  });

  it('时刻线在 18 点之后时窗口也要盖住它', () => {
    const layout = buildTimeline([], [], { now: '22:40' });

    expect(layout.startMinute).toBe(7 * 60);
    expect(layout.endMinute).toBe(23 * 60);
    expect(layout.nowTop).toBeDefined();
  });

  it('条目早于窗口时向下扩展，并整点对齐', () => {
    const layout = buildTimeline([entry('a', '06:10', '06:40')], []);

    expect(layout.startMinute).toBe(6 * 60);
    // 06:10 距 06:00 十分钟：10 / 60 × 56
    expect(layout.blocks[0]?.top).toBeCloseTo(9.33, 2);
  });

  it('条目晚于窗口时向上扩展', () => {
    const layout = buildTimeline([entry('a', '23:20', '23:50')], []);

    expect(layout.endMinute).toBe(24 * 60);
  });

  it('重叠的两条并排分道', () => {
    const layout = buildTimeline([entry('a', '09:00', '10:00'), entry('b', '09:30', '10:30')], []);

    expect(layout.blocks.map((block) => [block.id, block.lane, block.lanes])).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
    ]);
  });

  it('不重叠的两条各占满宽', () => {
    const layout = buildTimeline([entry('a', '09:00', '10:00'), entry('b', '10:00', '11:00')], []);

    expect(layout.blocks.map((block) => block.lanes)).toEqual([1, 1]);
  });

  it('没时段的条目不排布，只进 unscheduled', () => {
    const layout = buildTimeline([entry('a', null, null), entry('b', '09:00', '09:30')], []);

    expect(layout.blocks.map((block) => block.id)).toEqual(['b']);
    expect(layout.unscheduled.map((item) => item.id)).toEqual(['a']);
  });

  it('忙碌时段铺在底层，宽度不分道', () => {
    const layout = buildTimeline([entry('a', '09:00', '10:00')], [busy('m', '08:00', '12:00')]);

    expect(layout.blocks[0]).toMatchObject({ id: 'm', kind: 'busy', tone: 'busy', lane: 0, lanes: 1 });
    expect(layout.blocks[1]).toMatchObject({ id: 'a', kind: 'entry', lanes: 1 });
  });

  it('当前时刻给定后窗口会盖住它', () => {
    expect(buildTimeline([], [], { now: '09:30' }).nowTop).toBe(140);
    const early = buildTimeline([], [], { now: '03:00' });
    expect(early.startMinute).toBe(3 * 60);
    expect(early.nowTop).toBe(0);
  });

  it('聚焦窗口覆盖当前时间前后三小时', () => {
    const layout = buildTimeline([], [], { now: '16:36', focusHours: 3 });

    expect(layout.startMinute).toBe(7 * 60);
    // 16:36 往后三小时是 19:36，窗口收在 20:00。
    expect(layout.endMinute).toBe(20 * 60);
  });

  it('聚焦窗口贴着午夜裁剪到当天范围内', () => {
    const early = buildTimeline([], [], { now: '02:00', focusHours: 3 });
    expect(early.startMinute).toBe(0);
    expect(early.endMinute).toBe(18 * 60);

    const late = buildTimeline([], [], { now: '23:00', focusHours: 3 });
    expect(late.startMinute).toBe(7 * 60);
    expect(late.endMinute).toBe(24 * 60);
  });

  it('不给时刻就不画线', () => {
    expect(buildTimeline([], []).nowTop).toBeNull();
  });

  it('时段本身不合法时按 15 分钟兜底', () => {
    const layout = buildTimeline([entry('a', '10:00', '10:00')], []);

    expect(layout.blocks[0]).toMatchObject({ start: '10:00', end: '10:15' });
    expect(layout.blocks[0]?.height).toBeGreaterThanOrEqual(26);
  });

  it('极短任务也留够点击高度', () => {
    const layout = buildTimeline([entry('a', '09:00', '09:05')], []);

    expect(layout.blocks[0]?.height).toBe(26);
  });
});

describe('packPointEntries', () => {
  const point = (id: string, title: string, start: string): TimelineEntry => ({
    id,
    title,
    slot: { start, end: start },
    tone: 'routine',
    point: true,
  });

  it('同一分钟的点合成一项', () => {
    const packed = packPointEntries([point('a', 'Touch-10', '10:00'), point('b', 'EMWF', '10:00')]);
    expect(packed).toHaveLength(1);
    expect(packed[0]?.title).toBe('Touch-10、EMWF');
    expect(packed[0]?.id).toBe('a');
  });

  it('时间不同的点各占一行', () => {
    expect(packPointEntries([point('a', '甲', '10:00'), point('b', '乙', '10:30')])).toHaveLength(2);
  });

  it('时间段任务不受影响', () => {
    const block: TimelineEntry = { id: 'c', title: '写稿', slot: { start: '10:00', end: '10:30' }, tone: 'task' };
    expect(packPointEntries([block])).toEqual([block]);
  });
});
