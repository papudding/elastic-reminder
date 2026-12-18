const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** ISO 8601 周序号：以 1 月 4 日所在周为第 1 周。 */
export function isoWeekNumber(day: Date): number {
  const target = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const weekday = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.floor((target.getTime() - yearStart.getTime()) / 86400000 / 7) + 1;
}

/** 12月18日 周五 · 第 51 周 */
export function chineseDateLabel(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return `${day.getUTCMonth() + 1}月${day.getUTCDate()}日 ${WEEKDAYS[day.getUTCDay()]} · 第 ${isoWeekNumber(day)} 周`;
}
