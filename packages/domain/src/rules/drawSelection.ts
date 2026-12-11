import type { DrawCandidate } from './drawCandidate.js';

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
): DrawCandidate[] {
  const target = Math.min(Math.max(count, 0), candidates.length);
  if (target === 0) {
    return [];
  }

  const shuffled = shuffle(candidates, random);
  const picked: DrawCandidate[] = [];

  const light = shuffled.find((candidate) => candidate.task.weight === 'light');
  if (light !== undefined) {
    picked.push(light);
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
