import type { TagRatio, TaskWeight } from '../model/index.js';
import type { DrawCandidate } from './drawCandidate.js';

export interface DrawPreferences {
  /** FR-16：按标签比例分配工作 / 个人名额，无标签任务补剩余名额。 */
  tagRatio?: TagRatio;
  /** FR-42：空闲缝隙碎片化时优先挑轻量任务。 */
  fragmented?: boolean;
}

const WEIGHT_RANK: Record<TaskWeight, number> = { light: 0, medium: 1, heavy: 2 };

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    const current = result[index] as T;
    result[index] = result[target] as T;
    result[target] = current;
  }
  return result;
}

/**
 * FR-10 / FR-12：从候选里抽 count 条，且只要存在轻量任务就必须抽到至少一条，
 * 避免抽出来的全是硬骨头。
 */
export function selectDraw(
  candidates: readonly DrawCandidate[],
  count: number,
  random: () => number,
  preferences: DrawPreferences = {},
): DrawCandidate[] {
  const target = Math.min(Math.max(count, 0), candidates.length);
  if (target === 0) {
    return [];
  }

  const shuffled = shuffle(candidates, random);
  if (preferences.fragmented === true) {
    shuffled.sort((a, b) => WEIGHT_RANK[a.task.weight] - WEIGHT_RANK[b.task.weight]);
  }
  const picked: DrawCandidate[] = [];

  const light = shuffled.find((candidate) => candidate.task.weight === 'light');
  if (light !== undefined) {
    picked.push(light);
  }

  const ratio = preferences.tagRatio;
  if (ratio !== undefined) {
    const quota = {
      work: Math.round(target * ratio.work),
      personal: Math.round(target * ratio.personal),
    };
    for (const tag of ['work', 'personal'] as const) {
      for (const candidate of shuffled) {
        if (picked.length >= target) {
          break;
        }
        if (picked.filter((item) => item.task.tags.includes(tag)).length >= quota[tag]) {
          break;
        }
        if (!picked.includes(candidate) && candidate.task.tags.includes(tag)) {
          picked.push(candidate);
        }
      }
    }
  }

  for (const candidate of shuffled) {
    if (picked.length >= target) {
      break;
    }
    if (!picked.includes(candidate)) {
      picked.push(candidate);
    }
  }
  return picked;
}
