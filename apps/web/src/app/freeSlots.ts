import { toMinutes, type BusyBlock, type CreateBusyBlockInput } from '@elastic-reminder/domain';

export interface SlotBlock {
  key: string;
  label: string;
  start: string;
  end: string;
}

/** FR-42：抽取前勾选「今天哪几个时段有空」，块划分与一天窗口 09:00–22:00 对齐。 */
export const SLOT_BLOCKS: readonly SlotBlock[] = [
  { key: 'morning', label: '上午', start: '09:00', end: '12:00' },
  { key: 'noon', label: '午间', start: '12:00', end: '14:00' },
  { key: 'afternoon', label: '下午', start: '14:00', end: '18:00' },
  { key: 'evening', label: '晚上', start: '18:00', end: '22:00' },
];

export interface SlotChoice extends SlotBlock {
  /** 已有忙碌时段压着的块不可勾选。 */
  occupied: boolean;
}

export function slotChoices(busyBlocks: readonly BusyBlock[]): SlotChoice[] {
  return SLOT_BLOCKS.map((block) => ({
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
