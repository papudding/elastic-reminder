import { describe, expect, it } from 'vitest';
import { slotBlocks, slotChoices, unselectedToBusyBlocks, SLOT_BLOCKS } from '../src/app/freeSlots';
import type { BusyBlock } from '@elastic-reminder/domain';

function busy(start: string, end: string): BusyBlock {
  return { id: `b-${start}`, start, end, label: '会议', note: '', remindMinutes: null, remindPaused: false, allDay: false, source: 'manual' };
}

describe('slotChoices', () => {
  it('工作日默认 17:00 收尾，没有晚上块', () => {
    const choices = slotChoices([]);

    expect(choices.map((choice) => choice.label)).toEqual(['上午', '下午']);
    expect(choices.every((choice) => !choice.occupied)).toBe(true);
  });

  it('周末默认仍到 22:00，保留晚上块', () => {
    const choices = slotChoices([], { dayType: 'weekend' });

    expect(choices.map((choice) => choice.label)).toEqual(['上午', '下午', '晚上']);
    expect(choices.at(-1)?.end).toBe('22:00');
  });

  it('与忙碌时段相交的块标为已占用', () => {
    const choices = slotChoices([busy('11:00', '13:00')]);

    expect(choices.filter((choice) => choice.occupied).map((choice) => choice.label)).toEqual(['上午']);
  });

  it('刚好贴着边界不算占用', () => {
    const choices = slotChoices([busy('12:00', '14:00')]);

    expect(choices.find((choice) => choice.label === '上午')?.occupied).toBe(false);
    expect(choices.find((choice) => choice.label === '下午')?.occupied).toBe(false);
  });

  it('块划分跟随排布窗口与午休设置', () => {
    const settings = {
      windowStartWorkday: '08:30',
      windowEndWorkday: '19:00',
      windowStartWeekend: '11:00',
      windowEndWeekend: '21:30',
      lunchStart: '12:30',
      lunchEnd: '13:30',
    };
    expect(slotBlocks(settings, 'workday')).toEqual([
      { key: 'morning', label: '上午', start: '08:30', end: '12:30' },
      { key: 'afternoon', label: '下午', start: '13:30', end: '18:00' },
      { key: 'evening', label: '晚上', start: '18:00', end: '19:00' },
    ]);
    expect(slotBlocks(settings, 'weekend')).toEqual([
      { key: 'morning', label: '上午', start: '11:00', end: '12:30' },
      { key: 'afternoon', label: '下午', start: '13:30', end: '18:00' },
      { key: 'evening', label: '晚上', start: '18:00', end: '21:30' },
    ]);
  });
});

describe('unselectedToBusyBlocks', () => {
  it('未勾选且没被占用的块写成忙碌时段', () => {
    const choices = slotChoices([]);
    const selected = new Set(['morning']);

    expect(unselectedToBusyBlocks(choices, selected)).toEqual([
      { start: '14:00', end: '17:00', label: '没勾选有空' },
    ]);
  });

  it('已占用的块不会被重复写入', () => {
    const choices = slotChoices([busy('15:00', '16:00')]);
    const selected = new Set(['morning']);

    expect(unselectedToBusyBlocks(choices, selected)).toEqual([]);
  });

  it('全部勾选时不写任何忙碌时段', () => {
    const choices = slotChoices([]);

    expect(unselectedToBusyBlocks(choices, new Set(choices.map((choice) => choice.key)))).toEqual([]);
  });

  it('块划分覆盖一天窗口', () => {
    expect(SLOT_BLOCKS[0]?.start).toBe('09:00');
    expect(SLOT_BLOCKS[SLOT_BLOCKS.length - 1]?.end).toBe('17:00');
  });
});
