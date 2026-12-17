import { toMinutes, type Settings, type TodayItem } from '@elastic-reminder/domain';
import type { BarkSender } from './bark.js';
import { localDateOf } from './reminderScheduler.js';

/** 到点后 5 分钟内还推：任务可能是到点前才排进来的，或者服务刚重启。 */
export const TASK_REMIND_LATE_LIMIT_SECONDS = 5 * 60;

export interface TaskStartSchedulerDeps {
  today: { getToday(date: string): Promise<TodayItem[]> };
  settings: { get(): Promise<Settings> };
  sender: BarkSender;
  clock: { now(): Date };
  /** 点通知回到今日清单的站点地址；为空就不带链接。 */
  publicUrl?: string | null;
  intervalMs?: number;
  lateLimitSeconds?: number;
  logger?: (message: string) => void;
}

export interface TaskStartScheduler {
  tick(): Promise<number>;
  start(): void;
  stop(): void;
}

function secondsOf(date: Date): number {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

/**
 * 弹性任务开始前的 Bark 提醒：按今日条目实际排的时段，提前 N 分钟推一条。
 * 固定项另有「到点确认开始」的提醒，这里跳过，避免同一条任务响两次。
 */
export function createTaskStartScheduler(deps: TaskStartSchedulerDeps): TaskStartScheduler {
  const logger = deps.logger ?? ((message: string) => console.warn(message));
  const lateLimit = deps.lateLimitSeconds ?? TASK_REMIND_LATE_LIMIT_SECONDS;
  const sent = new Set<string>();
  let timer: NodeJS.Timeout | null = null;

  function linkFor(entryId: string): string | null {
    const base = deps.publicUrl?.replace(/\/+$/, '') ?? '';
    return base === '' ? null : `${base}/?focus=${encodeURIComponent(entryId)}`;
  }

  async function tick(): Promise<number> {
    if (!deps.sender.configured) {
      return 0;
    }
    const settings = await deps.settings.get();
    const leadMinutes = settings.taskRemindMinutes;
    if (leadMinutes === null) {
      return 0;
    }
    const now = deps.clock.now();
    const date = localDateOf(now);
    const items = await deps.today.getToday(date);
    const nowSeconds = secondsOf(now);

    let pushed = 0;
    for (const item of items) {
      const { entry, task } = item;
      if (
        task.kind === 'routine' ||
        entry.completedAt !== null ||
        entry.skippedAt !== null ||
        entry.recommendedSlot === null
      ) {
        continue;
      }
      const { start, end } = entry.recommendedSlot;
      const startSeconds = toMinutes(start) * 60;
      const fireAt = startSeconds - leadMinutes * 60;
      // 提醒窗口一直开到开始后 5 分钟：刚排进来的任务即使已经过了「提前 10 分钟」，
      // 也要在开始前补一条，而不是因为错过点火时间就彻底不响。
      if (nowSeconds < fireAt || nowSeconds >= startSeconds + lateLimit) {
        continue;
      }
      const key = `${date}|${entry.id}|${start}|${String(leadMinutes)}`;
      if (sent.has(key)) {
        continue;
      }
      const minutesLeft = Math.max(0, Math.ceil((startSeconds - nowSeconds) / 60));
      const title =
        minutesLeft === 0
          ? `该开始了：${task.title}`
          : `${String(minutesLeft)} 分钟后：${task.title}`;
      const body = [
        `${start}–${end}`,
        task.estimatedMinutes === null ? '' : `约 ${String(task.estimatedMinutes)} 分钟`,
      ]
        .filter((part) => part !== '')
        .join(' · ');
      const ok = await deps.sender.send({
        node: start,
        title,
        body,
        url: linkFor(entry.id),
      });
      if (!ok) {
        logger(`任务开始提醒发送失败：${task.title}，下次检查再试`);
        continue;
      }
      sent.add(key);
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
      void tick().catch(() => undefined);
      timer = setInterval(() => {
        void tick().catch((error: unknown) =>
          logger(`任务开始提醒出错：${error instanceof Error ? error.message : String(error)}`),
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
