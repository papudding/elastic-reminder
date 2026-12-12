import type { BarkSender } from '../reminders/bark.js';
import { localDateOf } from '../reminders/reminderScheduler.js';
import { dueNoticeRun } from './dueNoticeRun.js';

/** 约期提前提醒固定在晚上 20:00 推，给第二天留出排时间的余地。 */
export const DUE_NOTICE_HOUR = 20;

export interface DueNoticeSchedulerDeps {
  tasks: Parameters<typeof dueNoticeRun>[0]['tasks'];
  db: Parameters<typeof dueNoticeRun>[0]['db'];
  sender: BarkSender;
  clock: { now(): Date };
  intervalMs?: number;
  logger?: (message: string) => void;
}

export function createDueNoticeScheduler(deps: DueNoticeSchedulerDeps) {
  let timer: NodeJS.Timeout | null = null;
  const lastRun = new Set<string>();
  async function tick(): Promise<number> {
    const now = deps.clock.now();
    if (now.getHours() !== DUE_NOTICE_HOUR) return 0;
    const today = localDateOf(now);
    if (lastRun.has(today)) return 0;
    lastRun.add(today);
    const result = await dueNoticeRun({ ...deps, clock: deps.clock }, today);
    if (result.sent > 0) (deps.logger ?? console.warn)(`约期提前提醒已推 ${result.sent} 条`);
    return result.sent;
  }
  return {
    tick,
    start(): void {
      if (timer !== null) return;
      timer = setInterval(() => void tick(), deps.intervalMs ?? 60_000);
      timer.unref();
    },
    stop(): void {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
  };
}
