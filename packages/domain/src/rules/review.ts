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
