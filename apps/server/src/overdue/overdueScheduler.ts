import type { ServerContainer } from '../container.js';
import { localDateOf } from '../reminders/reminderScheduler.js';
import { overdueRun } from './overdueRun.js';

export interface OverdueSchedulerOptions {
  container: ServerContainer;
  clock: { now(): Date };
  intervalMs?: number;
  logger?: (message: string) => void;
}

export interface OverdueScheduler {
  /** 跨到 00:00 时跑一次；重复触发由 overdueCountedOn 兜住。 */
  tick(): Promise<number | null>;
  start(): void;
  stop(): void;
}

const DEFAULT_INTERVAL_MS = 60_000;

export function createOverdueScheduler(options: OverdueSchedulerOptions): OverdueScheduler {
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const log = options.logger ?? ((message: string) => console.log(message));
  let timer: ReturnType<typeof setInterval> | null = null;

  async function tick(): Promise<number | null> {
    const now = options.clock.now();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (hhmm !== '00:00') {
      return null;
    }
    const date = localDateOf(now);
    const result = await overdueRun(options.container, date);
    if (result.counted > 0) {
      log(`逾期结算 ${date}：${result.counted} 条`);
    }
    return result.counted;
  }

  return {
    tick,
    start(): void {
      if (timer !== null) {
        return;
      }
      timer = setInterval(() => {
        void tick().catch((reason: unknown) => log(`逾期结算失败：${String(reason)}`));
      }, intervalMs);
      timer.unref?.();
      void tick().catch(() => undefined);
    },
    stop(): void {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
