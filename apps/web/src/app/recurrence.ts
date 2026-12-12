export const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function utcOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function isoOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** 0 = 周日 … 6 = 周六。 */
export function weekdayOf(date: string): number {
  return new Date(utcOf(date)).getUTCDay();
}

export function shiftDays(date: string, days: number): string {
  return isoOf(utcOf(date) + days * 86_400_000);
}

/**
 * 从 startDate（含当天）往后数 weeks 周，挑出周几在 weekdays 里的日期。
 * 按天存：同一条日程每天是一份，改一天不影响别的天。
 */
export function weeklyOccurrences(
  startDate: string,
  weekdays: number[],
  weeks = 8,
): string[] {
  const picks = new Set(weekdays);
  if (picks.size === 0) {
    return [];
  }
  const dates: string[] = [];
  for (let offset = 0; offset < weeks * 7; offset += 1) {
    const date = shiftDays(startDate, offset);
    if (picks.has(weekdayOf(date))) {
      dates.push(date);
    }
  }
  return dates;
}
