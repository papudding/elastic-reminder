import type { TodayEntrySource } from '@elastic-reminder/domain';

/** 只有固定项打卡可以撤销；弹性任务完成即归档，撤销会留下脏记录。 */
export function canUndoCompletion(source: TodayEntrySource): boolean {
  return source === 'routine';
}
