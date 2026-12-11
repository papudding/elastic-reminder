import { useEffect } from 'react';
import { dueReviewNode, type ReviewNode } from '@elastic-reminder/domain';
import { useContainer } from './ContainerContext';
import { useRefresh } from './RefreshContext';
import { localDate } from './format';

const TICK_MS = 30_000;

// 模块级防重入：StrictMode 双挂载或时钟抖动时不允许两个 tick 并发跑节点。
let running = false;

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
        const settings = await container.settings.getSettings();
        const ran = readRan(date);
        const due = dueReviewNode(hhmm, settings.reviewNodes, ran);
        if (due === null) {
          return;
        }
        await container.reviewNode.runNode(due as ReviewNode, date);
        const updated = [...new Set([...ran, ...settings.reviewNodes.filter((node) => node <= due)])];
        localStorage.setItem(ranKey(date), JSON.stringify(updated));
        bump();
      } finally {
        running = false;
      }
    }
    void tick().catch(() => undefined);
    const timer = setInterval(() => void tick().catch(() => undefined), TICK_MS);
    return () => clearInterval(timer);
  }, [container, bump]);
}