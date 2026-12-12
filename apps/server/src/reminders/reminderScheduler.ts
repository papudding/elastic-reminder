import { pickReminderNode, type Notification } from '@elastic-reminder/domain';
import type { BarkSender } from './bark.js';
import type { ReminderStore } from './reminderStore.js';

const BODIES: Record<string, string> = {
  '09:00': '今天该抽任务了：打开清单看看',
  '14:00': '午后回顾：回收没做完的，再补抽一条',
  '17:00': '下班前回顾一下，别把事留到晚上',
  '22:00': '该收工了：没做完的带回任务库',
};

export function localDateOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function hhmmOf(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export interface ReminderSchedulerDeps {
  store: ReminderStore;
  sender: BarkSender;
  clock: { now(): Date };
  intervalMs?: number;
  logger?: (message: string) => void;
}

export interface ReminderScheduler {
  /** 跑一次检查；返回这次推了哪个节点（没推为 null）。 */
  tick(): Promise<string | null>;
  start(): void;
  stop(): void;
}

/** 服务端提醒：页面关着也能按节点把 Bark 推出去；数据操作仍由页面自己完成。 */
export function createReminderScheduler(deps: ReminderSchedulerDeps): ReminderScheduler {
  const logger = deps.logger ?? ((message: string) => console.warn(message));
  let timer: NodeJS.Timeout | null = null;

  async function tick(): Promise<string | null> {
    if (!deps.sender.configured) {
      return null;
    }
    const state = await deps.store.read();
    if (state.syncedAt === null || !state.notificationsEnabled) {
      return null;
    }
    const now = deps.clock.now();
    const date = localDateOf(now);
    const { push, markPushed } = pickReminderNode(hhmmOf(now), state.reviewNodes, state.pushed[date] ?? []);
    if (markPushed.length > 0) {
      await deps.store.markPushed(date, markPushed);
    }
    if (push === null) {
      return null;
    }
    const notification: Notification = {
      title: '弹性任务清单',
      body: BODIES[push] ?? '到点了，打开清单看看',
      node: push,
    };
    const ok = await deps.sender.send(notification);
    if (!ok) {
      logger(`Bark 推送失败，节点 ${push} 记为已推，避免重复打扰`);
    }
    return push;
  }

  return {
    tick,
    start() {
      if (timer !== null) {
        return;
      }
      void tick().catch(() => undefined);
      timer = setInterval(() => void tick().catch(() => undefined), deps.intervalMs ?? 30_000);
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
