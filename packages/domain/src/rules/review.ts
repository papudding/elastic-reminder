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