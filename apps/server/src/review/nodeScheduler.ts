import { dueReviewNode, type ReviewNode, type ReviewNodeResult } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { hhmmOf, localDateOf } from '../reminders/reminderScheduler.js';
import type { ReviewRunStore } from './reviewRunStore.js';

export interface NodeSchedulerOptions {
  container: ServerContainer;
  store: ReviewRunStore;
  clock: { now(): Date };
  intervalMs?: number;
  logger?: (message: string) => void;
}

export interface NodeScheduler {
  /** 跑一次到期节点；没有到期节点返回 null。测试直接调它。 */
  tick(): Promise<ReviewNodeResult | null>;
  start(): void;
  stop(): void;
}

const DEFAULT_INTERVAL_MS = 30_000;

/**
 * FR-50～FR-53：回顾节点改由服务端跑，页面关着也照常开今天的清单、回收、补抽。
 * 已跑节点落在 review-runs.json，重启后不会把同一个节点再跑一遍。
 */
export function createNodeScheduler(options: NodeSchedulerOptions): NodeScheduler {
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const log = options.logger ?? ((message: string) => console.log(message));
  let running = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  async function tick(): Promise<ReviewNodeResult | null> {
    if (running) {
      return null;
    }
    running = true;
    try {
      const now = options.clock.now();
      const date = localDateOf(now);
      const settings = await options.container.repositories.settings.get();
      const ran = await options.store.read(date);
      const enabled = [...new Set([...settings.reviewNodes, settings.closingTime])].sort();
      const due = dueReviewNode(hhmmOf(now), enabled, ran);
      if (due === null) {
        return null;
      }
      const result = await options.container.services.reviewNode.runNode(due as ReviewNode, date);
      await options.store.mark(
        date,
        enabled.filter((node) => node <= due),
      );
      if (result.ran) {
        log(
          `回顾节点 ${due}（${date}）已在服务端跑完：回收 ${result.recycled.length} 条，补抽 ${result.drawn.length} 条`,
        );
      }
      return result;
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start() {
      if (timer !== null) {
        return;
      }
      void tick().catch(() => undefined);
      timer = setInterval(() => void tick().catch(() => undefined), intervalMs);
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
