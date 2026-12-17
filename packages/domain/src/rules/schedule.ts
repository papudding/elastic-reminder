import type { BusyBlock, DayType, TaskWeight, TimeSlot, TodayEntrySource } from '../model/index.js';
import {
  DAY_WINDOW_END_WEEKEND,
  DAY_WINDOW_END_WORKDAY,
  DAY_WINDOW_START_WORKDAY,
  DAY_WINDOW_START_WEEKEND,
  LUNCH_END,
  LUNCH_START,
} from '../constants.js';
import { formatMinutes, freeWindows, toMinutes } from './busy.js';
import { applyBias } from './durationBias.js';

export interface SchedulableItem {
  taskId: string;
  source: TodayEntrySource;
  weight: TaskWeight;
  estimatedMinutes: number | null;
  /** 固定项的固定时间（分钟），给了就钉在这个点上，其余条目绕开。 */
  fixedStart?: number | null;
  /** 约期/截止日（YYYY-MM-DD）。约期越近越先排，避免临期才动手。 */
  dueDate?: string | null;
}

export interface SlotSuggestion {
  taskId: string;
  slot: TimeSlot;
}

/** 没填预估耗时时按轻重给的默认时长（分钟）。 */
export const SLOT_DEFAULT_MINUTES: Record<TaskWeight, number> = { light: 15, medium: 30, heavy: 60 };

const WEIGHT_RANK: Record<TaskWeight, number> = { heavy: 0, medium: 1, light: 2 };

/**
 * FR-73：把今日条目大致铺进空档。固定项优先，弹性任务重→轻；
 * 忙碌时段与已占用时段视为占用，放不下的条目不给时段。
 */
export function suggestSlots(
  items: readonly SchedulableItem[],
  occupied: readonly TimeSlot[],
  busyBlocks: readonly BusyBlock[],
  range: TimeSlot,
  options: { bias?: number } = {},
): SlotSuggestion[] {
  const bias = options.bias ?? 1;
  const durationOf = (item: SchedulableItem): number =>
    // FR-73：只有没填预估的才吃习惯校准，用户自己写的分钟数不动。
    item.estimatedMinutes ?? applyBias(SLOT_DEFAULT_MINUTES[item.weight], bias);

  const suggestions: SlotSuggestion[] = [];

  // 固定时间先钉住：跟着用户给的点走，既不看空档也不被挪动。
  const fixedItems = items
    .filter((item) => item.fixedStart !== null && item.fixedStart !== undefined)
    .sort((a, b) => (a.fixedStart ?? 0) - (b.fixedStart ?? 0));
  for (const item of fixedItems) {
    const start = item.fixedStart ?? 0;
    suggestions.push({
      taskId: item.taskId,
      slot: { start: formatMinutes(start), end: formatMinutes(start + durationOf(item)) },
    });
  }

  const blocked: BusyBlock[] = [
    // 全天日程不占排布时段。
    ...busyBlocks.filter((block) => !block.allDay),
    ...occupied.map((slot, index) => ({
      id: `occupied-${index}`,
      start: slot.start,
      end: slot.end,
      label: '',
      note: '',
      remindMinutes: null,
      remindPaused: false,
      allDay: false,
      source: 'manual' as const,
    })),
    ...suggestions.map((suggestion, index) => ({
      note: '',
      remindMinutes: null,
      remindPaused: false,
      allDay: false,
      source: 'manual' as const,
      id: `fixed-${index}`,
      start: suggestion.slot.start,
      end: suggestion.slot.end,
      label: '',
    })),
  ];
  const windows = freeWindows(range, blocked).map((slot) => ({
    start: toMinutes(slot.start),
    end: toMinutes(slot.end),
  }));

  const floating = items.filter((item) => item.fixedStart === null || item.fixedStart === undefined);
  if (windows.length === 0 || floating.length === 0) {
    return suggestions;
  }

  const ordered = [...floating].sort((a, b) => {
    // 约期优先：有约期的排前面，越临近越靠前；都没约期再比轻重。
    const dueA = a.dueDate ?? null;
    const dueB = b.dueDate ?? null;
    if (dueA !== dueB) {
      if (dueA === null) {
        return 1;
      }
      if (dueB === null) {
        return -1;
      }
      return dueA < dueB ? -1 : 1;
    }
    if (a.source === 'routine' && b.source !== 'routine') {
      return -1;
    }
    if (a.source !== 'routine' && b.source === 'routine') {
      return 1;
    }
    return WEIGHT_RANK[a.weight] - WEIGHT_RANK[b.weight];
  });

  let windowIndex = 0;
  let cursor = windows[0]?.start ?? 0;

  for (const item of ordered) {
    const duration = durationOf(item);
    let index = windowIndex;
    let start = index === windowIndex ? cursor : (windows[index]?.start ?? 0);
    while (index < windows.length && (windows[index]?.end ?? 0) - start < duration) {
      index += 1;
      start = windows[index]?.start ?? 0;
    }
    if (index >= windows.length) {
      continue;
    }
    const end = start + duration;
    suggestions.push({
      taskId: item.taskId,
      slot: { start: formatMinutes(start), end: formatMinutes(end) },
    });
    windowIndex = index;
    cursor = end;
  }
  return suggestions;
}

/** 排布窗口的六个可配置点，来自设置。 */
export interface SchedulingSettings {
  windowStartWorkday: string;
  windowEndWorkday: string;
  windowStartWeekend: string;
  windowEndWeekend: string;
  lunchStart: string;
  lunchEnd: string;
}

export const DEFAULT_SCHEDULING: SchedulingSettings = {
  windowStartWorkday: DAY_WINDOW_START_WORKDAY,
  windowEndWorkday: DAY_WINDOW_END_WORKDAY,
  windowStartWeekend: DAY_WINDOW_START_WEEKEND,
  windowEndWeekend: DAY_WINDOW_END_WEEKEND,
  lunchStart: LUNCH_START,
  lunchEnd: LUNCH_END,
};

/** 一天的可排布窗口：起点和终点按工作日/周末分别取设置值。 */
export function schedulingWindow(
  dayType: DayType,
  settings: SchedulingSettings = DEFAULT_SCHEDULING,
): TimeSlot {
  const weekend = dayType === 'weekend';
  return {
    start: weekend ? settings.windowStartWeekend : settings.windowStartWorkday,
    end: weekend ? settings.windowEndWeekend : settings.windowEndWorkday,
  };
}

/** 午休不排任务：把它当成一条隐形的忙碌时段，起止取设置值。 */
export function withLunchBreak(
  blocks: readonly BusyBlock[],
  settings: SchedulingSettings = DEFAULT_SCHEDULING,
): BusyBlock[] {
  return [
    ...blocks,
    {
      id: 'auto-lunch',
      start: settings.lunchStart,
      end: settings.lunchEnd,
      label: '午休',
      note: '',
      remindMinutes: null,
      allDay: false,
      remindPaused: false,
      source: 'manual',
    },
  ];
}

export interface FreeSchedulingInput {
  date: string;
  dayType: DayType;
  busyBlocks: readonly BusyBlock[];
  /** 已经排上的时段：排新时段时要绕开。 */
  occupied?: readonly TimeSlot[];
  settings?: SchedulingSettings;
  /** 今天会把窗口起点夹到当前时间。 */
  now?: Date;
}

/**
 * 当天真正能排任务的空档：窗口起点 → 终点，扣掉午休、忙碌时段与已占用时段。
 * AI 提示词和落库前校验共用这一套口径，避免模型排进午休或窗口外。
 */
export function freeSchedulingWindows(input: FreeSchedulingInput): TimeSlot[] {
  const settings = input.settings ?? DEFAULT_SCHEDULING;
  const now = input.now ?? new Date();
  const range = effectiveSchedulingRange(
    input.date,
    schedulingWindow(input.dayType, settings),
    now,
  );
  const occupiedBlocks: BusyBlock[] = (input.occupied ?? []).map((slot, index) => ({
    id: `occupied-${index}`,
    start: slot.start,
    end: slot.end,
    label: '',
    note: '',
    remindMinutes: null,
    remindPaused: false,
    allDay: false,
    source: 'manual',
  }));
  return freeWindows(range, [
    // 与 suggestSlots 一致：全天日程不占排布时段。
    ...withLunchBreak(input.busyBlocks.filter((block) => !block.allDay), settings),
    ...occupiedBlocks,
  ]);
}

/** 时段必须完整落在某一条空档里；跨午休、跨忙碌时段或窗口外都不行。 */
export function slotFitsWindows(slot: TimeSlot, windows: readonly TimeSlot[]): boolean {
  const start = toMinutes(slot.start);
  const end = toMinutes(slot.end);
  if (start >= end) {
    return false;
  }
  return windows.some(
    (window) => toMinutes(window.start) <= start && end <= toMinutes(window.end),
  );
}

function localDateOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 排布今天时，窗口起点不能早于当前分钟；窗口已经结束就收成空区间。
 * 过去或未来的日期仍按完整窗口排。
 */
export function effectiveSchedulingRange(date: string, range: TimeSlot, now: Date): TimeSlot {
  if (date !== localDateOf(now)) {
    return range;
  }
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const end = toMinutes(range.end);
  const start = Math.min(Math.max(toMinutes(range.start), nowMinutes), end);
  return { start: formatMinutes(start), end: range.end };
}
