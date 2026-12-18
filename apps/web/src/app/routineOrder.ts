import type { TodayItem } from '@elastic-reminder/domain';
import type { AckInfo } from '../data/ackClient';

/**
 * 到点提醒已经推过、还没确认开始的条目。
 * 跟清单里「确认开始」按钮同一个口径，两处判断别走散。
 */
export function needsStartConfirm(ack: AckInfo | null | undefined): boolean {
  return ack?.status === 'pending' && ack.attempts > 0;
}

export interface RoutineBuckets {
  /** 需要确认开始的条目：顶到清单最上面，不跟分类沉下去。 */
  pending: TodayItem[];
  /** 其余条目：仍按分类分组。 */
  rest: TodayItem[];
}

/** 摘出要置顶的条目，其余保持调用方给的顺序（今日页已按时间排过）。 */
export function splitStartConfirm(items: TodayItem[], acks: Map<string, AckInfo>): RoutineBuckets {
  const pending: TodayItem[] = [];
  const rest: TodayItem[] = [];
  for (const item of items) {
    if (needsStartConfirm(acks.get(item.entry.id))) {
      pending.push(item);
    } else {
      rest.push(item);
    }
  }
  return { pending, rest };
}
