import type { DayPlanRepository, SettingsRepository, TaskRepository } from '../ports/index.js';
import {
  parseRoutineCheckinWindowDays,
  routineCheckinWindow,
  summarizeRoutineCheckins,
  type RoutineCheckinReport,
} from '../rules/routineCheckins.js';
import type { StaleGovernanceService } from './staleGovernanceService.js';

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

export interface StatsServiceDeps {
  dayPlans: DayPlanRepository;
  tasks: TaskRepository;
  settings: SettingsRepository;
  stale: StaleGovernanceService;
}

/** 周一为一周起点，与中文作息习惯一致。 */
function mondayOf(date: string): string {
  const day = new Date(`${date}T00:00:00.000Z`);
  const offset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - offset);
  return day.toISOString().slice(0, 10);
}

/** P1 / P2：统计与复盘。 */
export class StatsService {
  private readonly deps: StatsServiceDeps;

  constructor(deps: StatsServiceDeps) {
    this.deps = deps;
  }

  /**
   * FR-80：按周展示实际完成量。抽取数只算抽取来源，完成数算完成的弹性条目
   * （抽取 + 手动，不含固定项打卡），口径服务于调整抽取数量与节奏。
   */
  async weeklyCompletion(from: string, to: string): Promise<WeeklyCompletion[]> {
    const plans = await this.deps.dayPlans.listRange(from, to);
    const buckets = new Map<string, WeeklyCompletion>();
    for (const plan of plans) {
      const weekStart = mondayOf(plan.date);
      const bucket = buckets.get(weekStart) ?? { weekStart, drawnCount: 0, completedCount: 0 };
      for (const entry of plan.entries) {
        if (entry.source === 'draw') {
          bucket.drawnCount += 1;
        }
        if (entry.source !== 'routine' && entry.completedAt !== null) {
          bucket.completedCount += 1;
        }
      }
      buckets.set(weekStart, bucket);
    }
    return [...buckets.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  }

  /** 固定项打卡汇总与逐日明细（只读）：窗口内 routine 条目按固定项与日期聚合。 */
  async routineCheckins(today: string, windowDays: 7 | 30): Promise<RoutineCheckinReport> {
    const days = parseRoutineCheckinWindowDays(windowDays);
    const { from, to } = routineCheckinWindow(today, days);
    const plans = await this.deps.dayPlans.listRange(from, to);
    const taskIds = new Set<string>();
    for (const plan of plans) {
      for (const entry of plan.entries) {
        if (entry.source === 'routine' && entry.date >= from && entry.date <= to) {
          taskIds.add(entry.taskId);
        }
      }
    }
    const tasks = taskIds.size > 0 ? await this.deps.tasks.listByIds([...taskIds]) : [];
    return summarizeRoutineCheckins(plans, tasks, today, days);
  }

  /** FR-81：库健康度，按滞留提醒阈值统计在库弹性任务的数量与占比。 */
  async poolHealth(): Promise<PoolHealth> {
    const settings = await this.deps.settings.get();
    const [pool, stale] = await Promise.all([
      this.deps.tasks.list({ kind: 'flexible', status: ['pool'] }),
      this.deps.stale.scanStale(settings.staleRemindDays),
    ]);
    return {
      totalCount: pool.length,
      staleCount: stale.length,
      staleRatio: pool.length === 0 ? 0 : Math.round((stale.length / pool.length) * 100) / 100,
    };
  }
}