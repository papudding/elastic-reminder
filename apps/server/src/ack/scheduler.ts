import { toMinutes, type DayPlan, type Task, type TaskFilter } from '@elastic-reminder/domain';
import type { BarkSender } from '../reminders/bark.js';
import { hhmmOf, localDateOf } from '../reminders/reminderScheduler.js';
import type { AckStore } from './store.js';
import { ackToken } from './token.js';

/** 没确认就每 3 分钟再提醒一次，最多 5 次；第 5 次之后再过 3 分钟还没确认就算这轮没开始。 */
export const ACK_RETRY_MS = 3 * 60_000;
export const ACK_MAX_ATTEMPTS = 5;

export interface AckSchedulerDeps {
  store: AckStore;
  routines: { materializeForDate(date: string): Promise<DayPlan> };
  tasks: { list(filter?: TaskFilter): Promise<Task[]> };
  sender: BarkSender;
  clock: { now(): Date };
  secret: string;
  /** 提醒里带的确认链接前缀，例如 https://example.com 或 http://127.0.0.1:8790。 */
  publicUrl: string;
  retryMs?: number;
  maxAttempts?: number;
  intervalMs?: number;
  logger?: (message: string) => void;
}

export interface AckScheduler {
  /** 跑一次检查，返回这次推了几条。 */
  tick(): Promise<number>;
  start(): void;
  stop(): void;
}

export function createAckScheduler(deps: AckSchedulerDeps): AckScheduler {
  const logger = deps.logger ?? ((message: string) => console.warn(message));
  const retryMs = deps.retryMs ?? ACK_RETRY_MS;
  const maxAttempts = deps.maxAttempts ?? ACK_MAX_ATTEMPTS;
  let timer: NodeJS.Timeout | null = null;

  async function tick(): Promise<number> {
    if (!deps.sender.configured) {
      return 0;
    }
    const now = deps.clock.now();
    const date = localDateOf(now);
    const minutesNow = toMinutes(hhmmOf(now));
    const plan = await deps.routines.materializeForDate(date);
    const routines = await deps.tasks.list({ kind: 'routine', parentId: null });
    const byId = new Map(routines.map((routine) => [routine.id, routine]));

    let sent = 0;
    for (const entry of plan.entries) {
      if (entry.completedAt !== null || entry.skippedAt !== null) {
        continue;
      }
      const routine = byId.get(entry.taskId);
      if (routine === undefined || routine.fixedTime === null) {
        continue;
      }
      // 提醒跟条目今天实际排的时段走：在今日页把固定项挪到新时段后，到点提醒也顺延，
      // 不然「挪到空闲」只改了卡片上的时间，Bark 还是按原来那个固定时间响。
      // 还没排时段（页面没打开过）时退回固定时间。
      const remindAt = entry.recommendedSlot?.start ?? routine.fixedTime;
      if (minutesNow < toMinutes(remindAt)) {
        continue;
      }
      let record = deps.store.get(entry.id);
      if (record !== null && record.status !== 'pending') {
        continue;
      }
      if (record === null) {
        record = deps.store.create({ entryId: entry.id, date, taskId: routine.id });
      }
      if (record.attempts >= maxAttempts) {
        deps.store.abandon(entry.id, now.toISOString());
        logger(`${routine.title} 提醒 ${maxAttempts} 次没确认，记为这轮没开始`);
        continue;
      }
      if (
        record.attempts > 0 &&
        record.lastSentAt !== null &&
        now.getTime() - Date.parse(record.lastSentAt) < retryMs
      ) {
        continue;
      }
      const url = `${deps.publicUrl.replace(/\/+$/, '')}/ack/${date}/${entry.id}?t=${ackToken(
        deps.secret,
        date,
        entry.id,
      )}`;
      const ok = await deps.sender.send({
        title: `该开始了：${routine.title}`,
        body: `点一下确认开始（第 ${record.attempts + 1}/${maxAttempts} 次）。不理它每 ${
          Math.round(retryMs / 60_000)
        } 分钟再提醒，${maxAttempts} 次没确认就算这轮没开始。`,
        node: remindAt,
        url,
      });
      if (!ok) {
        logger(`Bark 推送失败：${routine.title}，下次检查再试`);
        continue;
      }
      deps.store.markSent(entry.id, now.toISOString());
      sent += 1;
    }
    return sent;
  }

  return {
    tick,
    start() {
      if (timer !== null) {
        return;
      }
      void tick().catch(() => undefined);
      timer = setInterval(() => void tick().catch(() => undefined), deps.intervalMs ?? 20_000);
      timer.unref?.();
    },
    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
