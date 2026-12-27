import type { RoutineCheckinStatus, RoutineTodayStatus } from '@elastic-reminder/domain';

export const ROUTINE_STATUS_LABELS: Record<RoutineCheckinStatus, string> = {
  completed: '已打卡',
  skipped: '已跳过',
  pending: '今日待打卡',
  missed: '未打卡',
};

export const ROUTINE_TODAY_STATUS_LABELS: Record<RoutineTodayStatus, string> = {
  ...ROUTINE_STATUS_LABELS,
  not_scheduled: '今日未投放',
};

/** number → `${value}%`；null → '—'。 */
export function formatCheckinRate(rate: number | null): string {
  return rate === null ? '—' : `${rate}%`;
}

/** ISO 时间戳 → 浏览器本地时区 HH:mm（24 小时制、两位补零）。 */
export function formatCheckinTime(iso: string): string {
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) {
    // 非法输入不得回显原始文本，退回合法 HH:mm 形状的占位。
    return '00:00';
  }
  const hours = String(time.getHours()).padStart(2, '0');
  const minutes = String(time.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}
