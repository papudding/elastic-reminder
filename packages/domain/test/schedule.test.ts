import { describe, expect, it } from 'vitest';
import type { TaskWeight, TodayEntrySource } from '../src/model/index.js';
import { suggestSlots } from '../src/rules/index.js';

const RANGE = { start: '09:00', end: '22:00' };

function item(
  taskId: string,
  weight: TaskWeight,
  estimatedMinutes: number | null = null,
  source: TodayEntrySource = 'draw',
) {
  return { taskId, source, weight, estimatedMinutes };
}

describe('suggestSlots（FR-73）', () => {
  it('无忙碌时段时顺序铺入：重任务在前，轻任务在后', () => {
    const slots = suggestSlots([item('light', 'light'), item('heavy', 'heavy')], [], [], RANGE);

    expect(slots).toEqual([
      { taskId: 'heavy', slot: { start: '09:00', end: '10:00' } },
      { taskId: 'light', slot: { start: '10:00', end: '10:15' } },
    ]);
  });

  it('没填预估耗时按轻重取默认时长', () => {
    const slots = suggestSlots([item('medium', 'medium')], [], [], RANGE);

    expect(slots[0]?.slot).toEqual({ start: '09:00', end: '09:30' });
  });

  it('填了预估耗时时按预估时长', () => {
    const slots = suggestSlots([item('a', 'light', 45)], [], [], RANGE);

    expect(slots[0]?.slot).toEqual({ start: '09:00', end: '09:45' });
  });

  it('跳过忙碌时段', () => {
    const busy = [{ id: 'b1', start: '09:00', end: '10:00', label: '开会', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' as const }];
    const slots = suggestSlots([item('heavy', 'heavy')], [], busy, RANGE);

    expect(slots[0]?.slot).toEqual({ start: '10:00', end: '11:00' });
  });

  it('已有时段视为占用，新任务排在后面', () => {
    const occupied = [{ start: '09:00', end: '10:00' }];
    const slots = suggestSlots([item('medium', 'medium')], occupied, [], RANGE);

    expect(slots[0]?.slot).toEqual({ start: '10:00', end: '10:30' });
  });

  it('固定项优先排入', () => {
    const slots = suggestSlots([item('heavy', 'heavy'), item('routine', 'light', 10, 'routine')], [], [], RANGE);

    expect(slots[0]?.taskId).toBe('routine');
    expect(slots[1]?.slot).toEqual({ start: '09:10', end: '10:10' });
  });

  it('放不下的任务不给时段，后面的小任务仍可排入', () => {
    const busy = [{ id: 'b1', start: '09:45', end: '22:00', label: '外出', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' as const }];
    const slots = suggestSlots([item('heavy', 'heavy'), item('light', 'light')], [], busy, RANGE);

    expect(slots).toEqual([{ taskId: 'light', slot: { start: '09:00', end: '09:15' } }]);
  });

  it('窗口被占满时全部不给时段', () => {
    const busy = [{ id: 'b1', start: '09:00', end: '22:00', label: '全天', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' as const }];
    const slots = suggestSlots([item('light', 'light')], [], busy, RANGE);

    expect(slots).toEqual([]);
  });
});

describe('约期排序', () => {
  it('有约期的排在前面，越临近越靠前', () => {
    const base = item('普通', 'heavy');
    const late = { ...item('远约期', 'light'), dueDate: '2026-12-20' };
    const soon = { ...item('近约期', 'light'), dueDate: '2026-12-15' };
    const slots = suggestSlots([base, late, soon], [], [], RANGE);
    expect(slots.map((slot) => slot.taskId)).toEqual(['近约期', '远约期', '普通']);
  });
});

describe('固定时间（固定项）', () => {
  it('给了固定时间的条目钉在点上，不看空档', () => {
    const busy = [{ id: 'b1', start: '09:00', end: '12:00', label: '开会', note: '', remindMinutes: null, allDay: false, remindPaused: false, source: 'manual' as const }];
    const slots = suggestSlots(
      [{ taskId: 'routine', source: 'routine', weight: 'light', estimatedMinutes: 20, fixedStart: 10 * 60 }],
      [],
      busy,
      RANGE,
    );

    expect(slots).toEqual([{ taskId: 'routine', slot: { start: '10:00', end: '10:20' } }]);
  });

  it('其它条目绕开固定时间', () => {
    const slots = suggestSlots(
      [
        { taskId: 'routine', source: 'routine', weight: 'light', estimatedMinutes: 30, fixedStart: 9 * 60 },
        item('heavy', 'heavy'),
      ],
      [],
      [],
      RANGE,
    );

    expect(slots).toEqual([
      { taskId: 'routine', slot: { start: '09:00', end: '09:30' } },
      { taskId: 'heavy', slot: { start: '09:30', end: '10:30' } },
    ]);
  });

  it('两个固定时间各就各位', () => {
    const slots = suggestSlots(
      [
        { taskId: 'b', source: 'routine', weight: 'light', estimatedMinutes: 15, fixedStart: 8 * 60 },
        { taskId: 'a', source: 'routine', weight: 'light', estimatedMinutes: 15, fixedStart: 7 * 60 },
      ],
      [],
      [],
      RANGE,
    );

    expect(slots.map((slot) => slot.taskId)).toEqual(['a', 'b']);
    expect(slots.map((slot) => slot.slot.start)).toEqual(['07:00', '08:00']);
  });
});
