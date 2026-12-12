import { toMinutes, type BusyBlock, type DayContext } from '@elastic-reminder/domain';
import type { BarkSender } from './bark.js';
import { localDateOf } from './reminderScheduler.js';

/** 提前提醒只在到点后 1 分钟内推一次；服务重启错过窗口就不补推，免得半夜连着响。 */
export const BUSY_FIRE_WINDOW_SECONDS = 60;
/** 错过超过这么久就不补推了。 */
export const BUSY_LATE_LIMIT_SECONDS = 5 * 60;

export interface BusySchedulerDeps {
  dayContexts: { get(date: string): Promise<DayContext | null> };
  sender: BarkSender;
  clock: { now(): Date };
  intervalMs?: number;
  logger?: (message: string) => void;
}

export interface BusyScheduler {
  tick(): Promise<number>;
  start(): void;
  stop(): void;
}

function secondsOf(date: Date): number {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

export function createBusyScheduler(deps: BusySchedulerDeps): BusyScheduler {
  const logger = deps.logger ?? ((message: string) => console.warn(message));
  const sent = new Set<string>();
  let timer: NodeJS.Timeout | null = null;

  function dueBlocks(blocks: BusyBlock[], nowSeconds: number, lateLimit: number): BusyBlock[] {
    return blocks.filter((block) => {
      if (block.allDay || block.remindPaused || block.remindMinutes === null) {
        return false;
      }
      const fireAt = toMinutes(block.start) * 60 - block.remindMinutes * 60;
      return nowSeconds >= fireAt && nowSeconds < fireAt + lateLimit;
    });
  }

  async function tick(): Promise<number> {
    if (!deps.sender.configured) {
      return 0;
    }
    const now = deps.clock.now();
    const date = localDateOf(now);
    const context = await deps.dayContexts.get(date);
    if (context === null) {
      return 0;
    }
    const nowSeconds = secondsOf(now);
    const due = dueBlocks(context.busyBlocks, nowSeconds, BUSY_FIRE_WINDOW_SECONDS);
    let pushed = 0;
    for (const block of due) {
      const key = `${date}|${block.id}|${block.start}|${block.remindMinutes}`;
      if (sent.has(key)) {
        continue;
      }
      const minutes = block.remindMinutes ?? 0;
      const title = minutes === 0 ? `开始了：${block.label}` : `${minutes} 分钟后：${block.label}`;
      const body = [`${block.start}–${block.end}`, block.note].filter((part) => part !== '').join(' · ');
      const ok = await deps.sender.send({
        node: 'busy-reminder',
        title,
        body: body === '' ? `${block.start}–${block.end}` : body,
      });
      sent.add(key);
      if (!ok) {
        logger('忙碌时段提醒发送失败：Bark 没接住');
        continue;
      }
      pushed += 1;
    }
    return pushed;
  }

  return {
    tick,
    start(): void {
      if (timer !== null) {
        return;
      }
      // 重启后错过的提醒不补推，所以启动时把已过窗口的块记成已发送。
      void (async () => {
        const now = deps.clock.now();
        const context = await deps.dayContexts.get(localDateOf(now));
        for (const block of context?.busyBlocks ?? []) {
          if (block.remindMinutes === null) {
            continue;
          }
          const fireAt = toMinutes(block.start) * 60 - block.remindMinutes * 60;
          if (secondsOf(now) >= fireAt + BUSY_LATE_LIMIT_SECONDS) {
            sent.add(`${localDateOf(now)}|${block.id}|${block.start}|${block.remindMinutes}`);
          }
        }
      })();
      timer = setInterval(() => {
        void tick().catch((error: unknown) =>
          logger(`忙碌时段提醒出错：${error instanceof Error ? error.message : String(error)}`),
        );
      }, deps.intervalMs ?? 30_000);
      timer.unref?.();
    },
    stop(): void {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
