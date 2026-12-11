import { z } from 'zod';
import type { DayPlan, Task, TaskWeight } from '../model/index.js';
import { localDateSchema } from '../model/common.js';

/** FR-70：近期完成情况的默认窗口，含当天共 7 天。 */
export const HISTORY_WINDOW_DAYS = 7;

const MAX_TITLES = 5;

export interface WeightStat {
  drawn: number;
  completed: number;
}

export interface HistorySummary {
  from: string;
  to: string;
  drawnCount: number;
  completedCount: number;
  byWeight: Record<TaskWeight, WeightStat>;
  /** 近期被手动放进今日的任务：用户主动想要的历史反馈。 */
  manualTitles: string[];
  /** 窗口内带进度回库、还没做完的任务。 */
  carryOverTitles: string[];
}

const weightStatSchema = z.object({
  drawn: z.number().int().min(0),
  completed: z.number().int().min(0),
});

/** 服务端接收历史摘要时按这份结构校验。 */
export const historySummarySchema = z.object({
  from: localDateSchema,
  to: localDateSchema,
  drawnCount: z.number().int().min(0),
  completedCount: z.number().int().min(0),
  byWeight: z.object({
    light: weightStatSchema,
    medium: weightStatSchema,
    heavy: weightStatSchema,
  }),
  manualTitles: z.array(z.string().max(200)).max(MAX_TITLES),
  carryOverTitles: z.array(z.string().max(200)).max(MAX_TITLES),
});

export function historyWindow(date: string, days = HISTORY_WINDOW_DAYS): { from: string; to: string } {
  const end = new Date(`${date}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() - (days - 1));
  return { from: end.toISOString().slice(0, 10), to: date };
}

/** 纯统计，不落库；给 AI 提示词与复盘用。 */
export function summarizeHistory(
  plans: readonly DayPlan[],
  tasks: readonly Task[],
  from: string,
  to: string,
): HistorySummary {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const byWeight: Record<TaskWeight, WeightStat> = {
    light: { drawn: 0, completed: 0 },
    medium: { drawn: 0, completed: 0 },
    heavy: { drawn: 0, completed: 0 },
  };
  const manual: { title: string; at: string }[] = [];
  let drawnCount = 0;
  let completedCount = 0;

  for (const plan of plans) {
    if (plan.date < from || plan.date > to) {
      continue;
    }
    for (const item of plan.entries) {
      const task = byId.get(item.taskId);
      if (task === undefined || item.source === 'routine') {
        continue;
      }
      if (item.source === 'draw') {
        drawnCount += 1;
        byWeight[task.weight].drawn += 1;
      }
      if (item.source === 'manual') {
        manual.push({ title: task.title, at: item.createdAt });
      }
      if (item.completedAt !== null) {
        completedCount += 1;
        byWeight[task.weight].completed += 1;
      }
    }
  }

  const fromTime = Date.parse(`${from}T00:00:00.000Z`);
  const carryOver = tasks
    .filter((task) => task.status === 'pool' && task.progress > 0 && Date.parse(task.lastTouchedAt) >= fromTime)
    .sort((a, b) => b.lastTouchedAt.localeCompare(a.lastTouchedAt));

  return {
    from,
    to,
    drawnCount,
    completedCount,
    byWeight,
    manualTitles: manual
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, MAX_TITLES)
      .map((item) => item.title),
    carryOverTitles: carryOver.slice(0, MAX_TITLES).map((task) => task.title),
  };
}
