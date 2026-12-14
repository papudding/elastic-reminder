import type { BarkSender } from '../reminders/bark.js';
import { localDateOf } from '../reminders/reminderScheduler.js';
import { dueDigestRun } from './dueDigestRun.js';

/** 截止日次日的晨报固定在早上 08:00 推。 */
export const DUE_DIGEST_HOUR = 8;

export interface DueDigestSchedulerDeps {
  tasks: Parameters<typeof dueDigestRun>[0]['tasks'];
  db: Parameters<typeof dueDigestRun>[0]['db'];
  sender: BarkSender;
  clock: { now(): Date };
  intervalMs?: number;
  logger?: (message: string) => void;
}

export function createDueDigestScheduler(deps: DueDigestSchedulerDeps) {
  let timer: NodeJS.Timeout | null = null;
  const lastRun = new Set<string>();
  async function tick(): Promise<number> {
    const now = deps.clock.now();
    if (now.getHours() !== DUE_DIGEST_HOUR) {
      return 0;
    }
    const today = localDateOf(now);
    if (lastRun.has(today)) {
      return 0;
    }
    lastRun.add(today);
    const result = await dueDigestRun({ ...deps, clock: deps.clock }, today);
    if (result.sent > 0) {
      (deps.logger ?? console.warn)(`截止晨报已推：昨天 ${result.unfinished} 条没做完`);
    }
    return result.sent;
  }
  return {
    tick,
    start(): void {
      if (timer !== null) {
        return;
      }
      timer = setInterval(() => void tick(), deps.intervalMs ?? 60_000);
      timer.unref();
    },
    stop(): void {
      if (timer !== null) {
        clearInterval(timer);
      }
      timer = null;
    },
  };
}
