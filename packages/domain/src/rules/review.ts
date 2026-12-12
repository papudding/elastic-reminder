import { CLOSING_NODE } from '../constants.js';

/** 到点且启用、未执行过的最近节点；多个过期时只触发最近一个。 */
export function dueReviewNode(
  now: string,
  enabled: readonly string[],
  alreadyRan: readonly string[],
): string | null {
  const due = enabled.filter((node) => node <= now && !alreadyRan.includes(node));
  if (due.length === 0) {
    return null;
  }
  return due.reduce((latest, node) => (node > latest ? node : latest));
}

/**
 * 节点早于本次会话开始时间即为补触发。收官节点不补触发：晚上才打开应用时
 * 替用户收工会把今日清空，收官只在应用打开期间到点触发。
 */
export function shouldRunNode(node: string, sessionStart: string): boolean {
  return node !== CLOSING_NODE || node >= sessionStart;
}

/** 提醒最多补发 90 分钟：服务端/浏览器晚启动时，别在半夜补一条早上九点的提醒。 */
export const REMINDER_CATCH_UP_MINUTES = 90;

/**
 * 服务端定时器用：算出这一刻该推送哪个节点、以及哪些节点该记为已过。
 * 与 `dueReviewNode` 的区别是加了一条「太晚就不推」的窗口，避免长时间离线后补发一堆旧提醒。
 */
export function pickReminderNode(
  now: string,
  enabled: readonly string[],
  pushed: readonly string[],
): { push: string | null; markPushed: string[] } {
  const marked = enabled.filter((node) => node <= now);
  const due = marked.filter((node) => !pushed.includes(node));
  if (due.length === 0) {
    return { push: null, markPushed: [] };
  }
  const latest = due.reduce((a, b) => (b > a ? b : a));
  const late = minutesSince(latest, now) > REMINDER_CATCH_UP_MINUTES;
  return { push: late ? null : latest, markPushed: marked };
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':');
  return Number(h ?? 0) * 60 + Number(m ?? 0);
}

function minutesSince(hhmm: string, now: string): number {
  return minutesOf(now) - minutesOf(hhmm);
}
