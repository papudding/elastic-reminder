import { DomainError } from '../errors.js';
import type { Cycle, DayContext, DayType } from '../model/index.js';

const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 0 = 周日，6 = 周六。按 UTC 计算，避免本地时区把日期挪走。 */
export function weekdayOf(date: string): number {
  const match = LOCAL_DATE_PATTERN.exec(date);
  if (match === null) {
    throw new DomainError(`日期需为 YYYY-MM-DD 格式：${date}`);
  }
  const [, year, month, day] = match;
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay();
}

export function isNaturalWeekend(date: string): boolean {
  const weekday = weekdayOf(date);
  return weekday === 0 || weekday === 6;
}

export function defaultDayType(date: string): DayType {
  return isNaturalWeekend(date) ? 'weekend' : 'workday';
}

export function defaultDayContext(date: string): DayContext {
  return { date, dayType: defaultDayType(date), busyBlocks: [], cycleOverride: null };
}

/** FR-34：调休可临时改当天算工作日还是周末，覆盖自然周几。 */
/** FR-75：weekly 按自然周几投放，不看调休覆盖；没写周几时永不投放。 */
export function isRoutineActive(
  cycle: Cycle,
  date: string,
  context: DayContext | null,
  cycleWeekday: number | null = null,
  cycleWeekdays: readonly number[] | undefined = [],
): boolean {
  if (cycle === 'weekly') {
    const days = (cycleWeekdays?.length ?? 0) > 0 ? (cycleWeekdays as number[]) : cycleWeekday === null ? [] : [cycleWeekday];
    return days.includes(weekdayOf(date));
  }
  const override = context?.cycleOverride ?? null;
  if (cycle === 'daily' || override === 'daily') {
    return true;
  }
  const dayIsWeekend = override === null ? isNaturalWeekend(date) : override === 'weekend';
  return cycle === 'weekend' ? dayIsWeekend : !dayIsWeekend;
}
