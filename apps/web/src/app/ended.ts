import type { BusyBlock, DayContext, Task } from '@elastic-reminder/domain';
import { toMinutes } from './timeline';

/** 判「已结束」只看两件事：屏上正在看哪天、现在几点。 */
export interface EndedClock {
  /** 屏上正在看的那一天，YYYY-MM-DD。 */
  date: string;
  /** 今天，YYYY-MM-DD。 */
  today: string;
  /** 当前时刻，HH:mm。 */
  now: string;
}

/** 「接下来 7 天」里的约期只需要标题和时刻就能显示。 */
export type DueItem = Pick<Task, 'title' | 'dueDate' | 'dueTime'>;

export interface UpcomingRow {
  date: string;
  /** 这一天还没结束的日程。 */
  blocks: BusyBlock[];
  /** 这一天到期的约期任务；约期不受日程的「已结束」影响。 */
  due: DueItem[];
}

/** 日程是否已经结束：只按今天此刻判，过去和未来的日期都不算。 */
export function isBusyBlockEnded(block: BusyBlock, clock: EndedClock): boolean {
  if (clock.date !== clock.today) {
    return false;
  }
  return toMinutes(block.end) <= toMinutes(clock.now);
}

/** 把当天的日程拆成「还没结束」和「已结束」两组，各自保持原来的顺序。 */
export function splitEndedBlocks(
  blocks: BusyBlock[],
  clock: EndedClock,
): { active: BusyBlock[]; ended: BusyBlock[] } {
  const active: BusyBlock[] = [];
  const ended: BusyBlock[] = [];
  for (const block of blocks) {
    (isBusyBlockEnded(block, clock) ? ended : active).push(block);
  }
  return { active, ended };
}

/**
 * 「接下来 7 天」的行：今天这一行只算还没结束的日程；
 * 一天里日程都结束了、也没有约期，这一行就不出现。
 */
export function upcomingRows(
  contexts: DayContext[],
  dueTasks: DueItem[],
  clock: Pick<EndedClock, 'today' | 'now'>,
): UpcomingRow[] {
  return contexts
    .map((context) => {
      const { active } = splitEndedBlocks(context.busyBlocks, {
        date: context.date,
        today: clock.today,
        now: clock.now,
      });
      const due = dueTasks.filter((task) => task.dueDate === context.date);
      return { date: context.date, blocks: active, due };
    })
    .filter((row) => row.blocks.length > 0 || row.due.length > 0);
}
