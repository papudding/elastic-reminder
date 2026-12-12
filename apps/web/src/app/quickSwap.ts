import type { Task } from '@elastic-reminder/domain';

/** FR-91：下滑换一条时挑的替补——取库里第一条不在今日列表里的。 */
export function pickReplacement(
  candidates: readonly { task: Task }[],
  inToday: ReadonlySet<string>,
): Task | null {
  for (const candidate of candidates) {
    if (!inToday.has(candidate.task.id)) {
      return candidate.task;
    }
  }
  return null;
}

/** 下拉多远算「换一条」，再小就是误触。 */
export const QUICK_SWAP_DISTANCE = 56;
