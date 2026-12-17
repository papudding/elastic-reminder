import type { TodayEntrySource } from '@elastic-reminder/domain';

/** 只有固定项打卡可以撤销；弹性任务完成即归档，撤销会留下脏记录。 */
export function canUndoCompletion(source: TodayEntrySource): boolean {
  return source === 'routine';
}

export type CompleteMode = 'direct' | 'confirm-fill' | 'blocked';

/**
 * 今日卡片的完成入口：
 * - 进度满：直接完成；
 * - 进度未满且没有子任务：先确认，再把进度补到 100；
 * - 有子任务但没全勾完，或者有子任务但进度还没同步：不给完成，
 *   因为 setProgress 不接受有子任务的任务。
 */
export function completeMode(
  progress: number,
  subtaskCount: number,
  unfinishedSubtaskCount: number,
): CompleteMode {
  if (unfinishedSubtaskCount > 0) {
    return 'blocked';
  }
  if (progress >= 100) {
    return 'direct';
  }
  if (subtaskCount > 0) {
    return 'blocked';
  }
  return 'confirm-fill';
}
