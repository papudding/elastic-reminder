import { InvalidTransitionError } from '../errors.js';
import type { TaskStatus } from '../model/index.js';

/**
 * PRD 3.3 状态流转：新增→在库，在库↔今日，今日→已完成→归档，在库→归档/冷冻。
 * done→pool 是撤销：NFR-04 要求进度变更可撤销，子任务取消勾选走这条。
 */
const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pool: ['today', 'archived', 'frozen'],
  today: ['pool', 'done'],
  done: ['archived', 'pool'],
  archived: ['pool'],
  frozen: ['pool'],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(from, to);
  }
}
