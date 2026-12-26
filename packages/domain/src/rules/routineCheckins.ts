import { z } from 'zod';
import { localDateSchema } from '../model/common.js';
import type { DayPlan, TodayEntry } from '../model/today.js';
import type { Task } from '../model/task.js';

export const ROUTINE_CHECKIN_WINDOW_DAYS = [7, 30] as const;
export type RoutineCheckinWindowDays = (typeof ROUTINE_CHECKIN_WINDOW_DAYS)[number];

export type RoutineCheckinStatus = 'completed' | 'skipped' | 'pending' | 'missed';
export type RoutineTodayStatus = RoutineCheckinStatus | 'not_scheduled';

export interface RoutineCheckinSummary {
  taskId: string;
  title: string;
  dueDays: number;
  completedDays: number;
  missedDays: number;
  completionRate: number | null;
  todayStatus: RoutineTodayStatus;
}

export interface RoutineCheckinDetail {
  date: string;
  taskId: string;
  title: string;
  status: RoutineCheckinStatus;
  entryId: string;
  completedAt: string | null;
}

export interface RoutineCheckinReport {
  today: string;
  from: string;
  to: string;
  windowDays: RoutineCheckinWindowDays;
  summaries: RoutineCheckinSummary[];
  details: RoutineCheckinDetail[];
}

const windowDaysSchema = z.union([z.literal(7), z.literal(30)], {
  error: '统计范围只能为 7 天或 30 天',
});

const STATUS_PRIORITY: Record<RoutineCheckinStatus, number> = {
  completed: 0,
  skipped: 1,
  pending: 2,
  missed: 3,
};

interface ClassifiedEntry {
  entry: TodayEntry;
  status: RoutineCheckinStatus;
}

/** 校验窗口天数，仅允许 7 或 30；非法抛 ZodError（首条 issue 文案：统计范围只能为 7 天或 30 天）。 */
export function parseRoutineCheckinWindowDays(value: unknown): RoutineCheckinWindowDays {
  return windowDaysSchema.parse(value);
}

/** 校验 today（真实 YYYY-MM-DD）并计算窗口；返回 { from, to }，含首尾，按自然日计算。 */
export function routineCheckinWindow(
  today: string,
  windowDays: RoutineCheckinWindowDays,
): { from: string; to: string } {
  localDateSchema.parse(today);
  const days = parseRoutineCheckinWindowDays(windowDays);
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  const from = new Date(Date.UTC(year, month - 1, day - (days - 1))).toISOString().slice(0, 10);
  return { from, to: today };
}

/** 按 R-04 判单条条目状态：已打卡 → 已跳过 → 今日待打卡 → 未打卡，命中即停。 */
export function classifyRoutineEntry(entry: TodayEntry, today: string): RoutineCheckinStatus {
  if (entry.completedAt !== null) {
    return 'completed';
  }
  if (entry.skippedAt !== null && entry.closedAt === null) {
    return 'skipped';
  }
  if (entry.date === today && entry.closedAt === null) {
    return 'pending';
  }
  return 'missed';
}

function compareCodePoint(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareEntryCandidate(a: ClassifiedEntry, b: ClassifiedEntry): number {
  const byStatus = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
  if (byStatus !== 0) {
    return byStatus;
  }
  const byCreatedAt = Date.parse(a.entry.createdAt) - Date.parse(b.entry.createdAt);
  if (byCreatedAt !== 0) {
    return byCreatedAt;
  }
  return compareCodePoint(a.entry.id, b.entry.id);
}

function compareTaskOrder(taskA: Task, taskB: Task): number {
  const byOrder = taskA.order - taskB.order;
  if (byOrder !== 0) {
    return byOrder;
  }
  const byCreatedAt = Date.parse(taskA.createdAt) - Date.parse(taskB.createdAt);
  if (byCreatedAt !== 0) {
    return byCreatedAt;
  }
  return compareCodePoint(taskA.id, taskB.id);
}

/** 纯聚合：按契约 §3 全部规则产报告；不改入参、不调用仓储。 */
export function summarizeRoutineCheckins(
  plans: readonly DayPlan[],
  tasks: readonly Task[],
  today: string,
  windowDays: RoutineCheckinWindowDays,
): RoutineCheckinReport {
  const days = parseRoutineCheckinWindowDays(windowDays);
  const { from, to } = routineCheckinWindow(today, days);

  const taskById = new Map<string, Task>();
  for (const task of tasks) {
    taskById.set(task.id, task);
  }

  // 每个「固定项 + 日期」选唯一代表条目：状态优先级 → createdAt 升序 → id 码点升序。
  const representatives = new Map<string, ClassifiedEntry>();
  for (const plan of plans) {
    for (const entry of plan.entries) {
      if (entry.source !== 'routine') {
        continue;
      }
      if (entry.date < from || entry.date > to) {
        continue;
      }
      if (!taskById.has(entry.taskId)) {
        continue;
      }
      const candidate: ClassifiedEntry = { entry, status: classifyRoutineEntry(entry, today) };
      const key = `${entry.taskId}\u0000${entry.date}`;
      const current = representatives.get(key);
      if (current === undefined || compareEntryCandidate(candidate, current) < 0) {
        representatives.set(key, candidate);
      }
    }
  }

  const byTask = new Map<string, ClassifiedEntry[]>();
  for (const representative of representatives.values()) {
    const list = byTask.get(representative.entry.taskId) ?? [];
    list.push(representative);
    byTask.set(representative.entry.taskId, list);
  }

  const summaries: RoutineCheckinSummary[] = [];
  for (const [taskId, entries] of byTask) {
    const task = taskById.get(taskId);
    if (task === undefined) {
      continue;
    }
    const dueDays = entries.length;
    const completedDays = entries.filter((item) => item.status === 'completed').length;
    const todayEntry = entries.find((item) => item.entry.date === today);
    summaries.push({
      taskId,
      title: task.title,
      dueDays,
      completedDays,
      missedDays: dueDays - completedDays,
      completionRate: dueDays === 0 ? null : Math.round((completedDays * 100) / dueDays),
      todayStatus: todayEntry?.status ?? 'not_scheduled',
    });
  }
  summaries.sort((a, b) => {
    const taskA = taskById.get(a.taskId);
    const taskB = taskById.get(b.taskId);
    if (taskA === undefined || taskB === undefined) {
      return 0;
    }
    return compareTaskOrder(taskA, taskB);
  });

  const details: RoutineCheckinDetail[] = [];
  for (const representative of representatives.values()) {
    const task = taskById.get(representative.entry.taskId);
    if (task === undefined) {
      continue;
    }
    details.push({
      date: representative.entry.date,
      taskId: representative.entry.taskId,
      title: task.title,
      status: representative.status,
      entryId: representative.entry.id,
      completedAt: representative.status === 'completed' ? representative.entry.completedAt : null,
    });
  }
  details.sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) {
      return byDate;
    }
    const taskA = taskById.get(a.taskId);
    const taskB = taskById.get(b.taskId);
    if (taskA === undefined || taskB === undefined) {
      return 0;
    }
    return compareTaskOrder(taskA, taskB);
  });

  return {
    today,
    from,
    to,
    windowDays: days,
    summaries,
    details,
  };
}
