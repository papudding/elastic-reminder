import { NotImplementedError } from '../errors.js';
import type { Task } from '../model/index.js';

/** P1 / P2：长期滞留任务治理，阈值口径见附录 B 待确认项。 */
export class StaleGovernanceService {
  /** FR-60：按最后触动时间识别长期未触动的任务。 */
  async scanStale(): Promise<Task[]> {
    throw new NotImplementedError('FR-60 扫描滞留任务');
  }

  /** FR-61：约一年未触动，提示「这事儿还想去吗」。 */
  async listRemindCandidates(): Promise<Task[]> {
    throw new NotImplementedError('FR-61 滞留提醒');
  }

  /** FR-62：每季度一次快速扫库。 */
  async quarterlySweep(): Promise<Task[]> {
    throw new NotImplementedError('FR-62 季度扫库');
  }

  /** FR-63：约半年没碰的任务移入冷冻区，从今日视野隐藏。 */
  async freezeStale(): Promise<Task[]> {
    throw new NotImplementedError('FR-63 冷冻区');
  }
}
