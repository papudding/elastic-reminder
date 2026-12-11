import { useEffect } from 'react';
import { dueReviewNode, shouldRunNode, type ReviewNode } from '@elastic-reminder/domain';
import { useContainer } from './ContainerContext';
import { useRefresh } from './RefreshContext';
import { localDate } from './format';

const TICK_MS = 30_000;

// 模块级防重入：StrictMode 双挂载或时钟抖动时不允许两个 tick 并发跑节点。
let running = false;
// 本次会话（页面打开）开始时间，用来区分到点触发与补触发。
let sessionStart: string | null = null;

function ranKey(date: string): string {
  return `elastic-reminder.review-runs.${date}`;
}

function readRan(date: string): string[] {
  try {
    const raw = localStorage.getItem(ranKey(date));
    return raw === null ? [] : (JSON.parse(raw) as string[]);
  } catch {
    return [];
  }
}

/** 决定这次 tick 跑哪个节点、以及把哪些节点记为已过；收官节点过期不补跑。 */
export function planTick(
  now: string,
  sessionStartHhmm: string,
  enabled: readonly string[],
  alreadyRan: readonly string[],
): { run: string | null; markRan: string[] } {
  const due = dueReviewNode(now, enabled, alreadyRan);
  if (due === null) {
    return { run: null, markRan: [] };
  }
  return {
    run: shouldRunNode(due, sessionStartHhmm) ? due : null,
    markRan: enabled.filter((node) => node <= due),
  };
}

/** FR-50～FR-53：应用打开期间每 30 秒检查一次；当天首次打开补触发最近一个过期节点。 */
export function useReviewScheduler(): void {
  const container = useContainer();
  const { bump } = useRefresh();

  useEffect(() => {
    async function tick(): Promise<void> {
      if (running) {
        return;
      }
      running = true;
      try {
        const date = localDate();
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        sessionStart ??= hhmm;
        const settings = await container.settings.getSettings();
        const ran = readRan(date);
        const { run, markRan } = planTick(hhmm, sessionStart, settings.reviewNodes, ran);
        if (run === null && markRan.length === 0) {
          return;
        }
        if (run !== null) {
          await container.reviewNode.runNode(run as ReviewNode, date);
        }
        localStorage.setItem(ranKey(date), JSON.stringify([...new Set([...ran, ...markRan])]));
        if (run !== null) {
          bump();
        }
      } finally {
        running = false;
      }
    }
    void tick().catch(() => undefined);
    const timer = setInterval(() => void tick().catch(() => undefined), TICK_MS);
    return () => clearInterval(timer);
  }, [container, bump]);
}
