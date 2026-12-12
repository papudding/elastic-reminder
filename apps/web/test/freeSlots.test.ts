import { describe, expect, it } from 'vitest';
import { slotChoices, unselectedToBusyBlocks, SLOT_BLOCKS } from '../src/app/freeSlots';
import type { BusyBlock } from '@elastic-reminder/domain';

function busy(start: string, end: string): BusyBlock {
  return { id: `b-${start}`, start, end, label: '会议', note: '', remindMinutes: null, remindPaused: false, allDay: false, source: 'manual' };
}

describe('slotChoices', () => {
  it('没有忙碌时段时四块都可选', () => {
    const choices = slotChoices([]);

    expect(choices.map((choice) => choice.label)).toEqual(['上午', '午间', '下午', '晚上']);
    expect(choices.every((choice) => !choice.occupied)).toBe(true);
  });

  it('与忙碌时段相交的块标为已占用', () => {
    const choices = slotChoices([busy('11:00', '13:00')]);

    expect(choices.filter((choice) => choice.occupied).map((choice) => choice.label)).toEqual(['上午', '午间']);
  });

  it('刚好贴着边界不算占用', () => {
    const choices = slotChoices([busy('12:00', '14:00')]);

    expect(choices.find((choice) => choice.label === '上午')?.occupied).toBe(false);
    expect(choices.find((choice) => choice.label === '下午')?.occupied).toBe(false);
  });
});

describe('unselectedToBusyBlocks', () => {
  it('未勾选且没被占用的块写成忙碌时段', () => {
    const choices = slotChoices([]);
    const selected = new Set(choices.filter((choice) => choice.key !== 'evening').map((choice) => choice.key));

    expect(unselectedToBusyBlocks(choices, selected)).toEqual([
      { start: '18:00', end: '22:00', label: '没勾选有空' },
    ]);
  });

  it('已占用的块不会被重复写入', () => {
    const choices = slotChoices([busy('19:00', '20:00')]);
    const selected = new Set(['morning', 'noon', 'afternoon']);

    expect(unselectedToBusyBlocks(choices, selected)).toEqual([]);
  });

  it('全部勾选时不写任何忙碌时段', () => {
    const choices = slotChoices([]);

    expect(unselectedToBusyBlocks(choices, new Set(choices.map((choice) => choice.key)))).toEqual([]);
  });

  it('块划分覆盖一天窗口', () => {
    expect(SLOT_BLOCKS[0]?.start).toBe('09:00');
    expect(SLOT_BLOCKS[SLOT_BLOCKS.length - 1]?.end).toBe('22:00');
  });
});
