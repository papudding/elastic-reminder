import {
  toMinutes,
  type BusyBlock,
  type CreateBusyBlockInput,
  type DayType,
  type SchedulingSettings,
} from '@elastic-reminder/domain';

export interface SlotBlock {
  key: string;
  label: string;
  start: string;
  end: string;
}

/** FR-42：按排布窗口与午休切块；午休本身不提供「有空」选项。 */
export function slotBlocks(
  settings?: SchedulingSettings,
  dayType: DayType = 'workday',
): SlotBlock[] {
  const weekend = dayType === 'weekend';
  const start = weekend
    ? settings?.windowStartWeekend ?? '10:00'
    : settings?.windowStartWorkday ?? '09:00';
  const end = weekend
    ? settings?.windowEndWeekend ?? '22:00'
    : settings?.windowEndWorkday ?? '17:00';
  const lunchStart = settings?.lunchStart ?? '12:00';
  const lunchEnd = settings?.lunchEnd ?? '14:00';
  const eveningStart = lunchEnd > '18:00' ? lunchEnd : '18:00';
  const capAtEnd = (time: string): string => (toMinutes(time) < toMinutes(end) ? time : end);
  return [
    { key: 'morning', label: '上午', start, end: capAtEnd(lunchStart) },
    { key: 'afternoon', label: '下午', start: lunchEnd, end: capAtEnd('18:00') },
    { key: 'evening', label: '晚上', start: eveningStart, end },
  ].filter((block) => toMinutes(block.start) < toMinutes(block.end));
}

export const SLOT_BLOCKS: readonly SlotBlock[] = slotBlocks();

export interface SlotChoice extends SlotBlock {
  /** 已有忙碌时段压着的块不可勾选。 */
  occupied: boolean;
}

export function slotChoices(
  busyBlocks: readonly BusyBlock[],
  options: { settings?: SchedulingSettings; dayType?: DayType } = {},
): SlotChoice[] {
  return slotBlocks(options.settings, options.dayType).map((block) => ({
    ...block,
    occupied: busyBlocks.some(
      (busy) => toMinutes(busy.start) < toMinutes(block.end) && toMinutes(busy.end) > toMinutes(block.start),
    ),
  }));
}

/** 没勾选有空的块按忙碌处理，抽取会跳过；已占用的块不重复写。 */
export function unselectedToBusyBlocks(
  choices: readonly SlotChoice[],
  selected: ReadonlySet<string>,
): CreateBusyBlockInput[] {
  return choices
    .filter((choice) => !choice.occupied && !selected.has(choice.key))
    .map((choice) => ({ start: choice.start, end: choice.end, label: '没勾选有空' }));
}
