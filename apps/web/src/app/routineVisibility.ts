import type { DayContext, Task } from '@elastic-reminder/domain';
import { isRoutineActive } from '@elastic-reminder/domain';

/** 今日页按任务当前周期过滤固定项；多选周几必须一起传，否则只会按旧的单周几判断。 */
export function isRoutineTaskActive(task: Task, date: string, context: DayContext): boolean {
  return isRoutineActive(task.cycle ?? 'daily', date, context, task.cycleWeekday, task.cycleWeekdays);
}
