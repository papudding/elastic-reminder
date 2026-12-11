import { NotImplementedError } from '../errors.js';
import type { Task } from '../model/index.js';

export type ReviewNode = '09:00' | '14:00' | '17:00' | '22:00';

/** P1：四个回顾节点，只做轻量检查与轻通知（FR-50～FR-53）。 */
export class ReviewNodeService {
  async runNode(_node: ReviewNode, _date: string): Promise<Task[]> {
    throw new NotImplementedError('FR-50～FR-53 回顾节点');
  }
}
