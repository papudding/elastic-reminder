import { NotImplementedError } from '../errors.js';

export interface WeeklyCompletion {
  weekStart: string;
  drawnCount: number;
  completedCount: number;
}

export interface PoolHealth {
  totalCount: number;
  staleCount: number;
  staleRatio: number;
}

/** P1 / P2：统计与复盘，骨架阶段只留契约。 */
export class StatsService {
  /** FR-80：按周展示实际完成量。 */
  async weeklyCompletion(_from: string, _to: string): Promise<WeeklyCompletion[]> {
    throw new NotImplementedError('FR-80 按周统计完成量');
  }

  /** FR-81：库健康度，长期未触动任务数量与占比。 */
  async poolHealth(): Promise<PoolHealth> {
    throw new NotImplementedError('FR-81 库健康度');
  }
}
