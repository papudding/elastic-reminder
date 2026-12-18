import { z } from 'zod';
import { hhmmSchema, isoTimestampSchema, localDateSchema } from './common.js';
import { storedTagsSchema, tagsInputSchema } from './tags.js';

export const taskKindSchema = z.enum(['flexible', 'routine']);
export type TaskKind = z.infer<typeof taskKindSchema>;

export const taskStatusSchema = z.enum(['pool', 'today', 'done', 'archived', 'frozen']);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskWeightSchema = z.enum(['light', 'medium', 'heavy']);
export type TaskWeight = z.infer<typeof taskWeightSchema>;

export const cycleSchema = z.enum(['daily', 'weekday', 'weekend', 'weekly']);
export type Cycle = z.infer<typeof cycleSchema>;

/** 日类型覆盖只允许三种老周期：每周固定项按自然周几投放，不受调休影响。 */
export const dayCycleSchema = z.enum(['daily', 'weekday', 'weekend']);
export type DayCycle = z.infer<typeof dayCycleSchema>;

/** 0 = 周日，6 = 周六，与 weekdayOf 一致。 */
export const cycleWeekdaySchema = z
  .number({ error: '周几需为 0～6 的整数' })
  .int('周几需为 0～6 的整数')
  .min(0, '周几需为 0～6 的整数')
  .max(6, '周几需为 0～6 的整数');
export type CycleWeekday = z.infer<typeof cycleWeekdaySchema>;

/** FR-75：每周周期必须带周几；其余周期不允许带，避免脏数据。 */
export function isCycleWeekdayValid(cycle: Cycle | null, cycleWeekday: number | null): boolean {
  return cycle === 'weekly' ? cycleWeekday !== null : cycleWeekday === null;
}

/** 只收 http/https 链接，避免 javascript: 之类的协议混进备注。 */
export const httpUrlSchema = z
  .string()
  .trim()
  .max(2000, '链接最多 2000 字')
  .refine((value) => /^https?:\/\/[^\s]+$/i.test(value), '链接要以 http:// 或 https:// 开头');

export const taskSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().min(1).nullable(),
  title: z.string().min(1).max(200),
  note: z.string().default(''),
  /** 固定项的参考链接（仪表盘、打卡页）。 */
  url: httpUrlSchema.nullable().optional(),
  kind: taskKindSchema,
  tags: storedTagsSchema.default([]),
  weight: taskWeightSchema.default('medium'),
  progress: z.number().int().min(0).max(100).default(0),
  status: taskStatusSchema.default('pool'),
  cycle: cycleSchema.nullable().default(null),
  cycleWeekday: cycleWeekdaySchema.nullable().default(null),
  /** 每周可多选：非空时优先于 cycleWeekday（老数据仍是单值）。 */
  cycleWeekdays: z.array(cycleWeekdaySchema).optional(),
  estimatedMinutes: z.number({ error: '预估分钟需为正整数' }).int('预估分钟需为正整数').positive('预估分钟需为正整数').nullable().default(null),
  /** 固定项的固定时间（HH:mm），排布时钉在这个点上，不被空档算法挪动。 */
  fixedTime: hhmmSchema.nullable().default(null),
  /** 固定项/任务的分类，今日页按它分段显示。 */
  category: z.string().trim().max(20, '分类最多 20 字').nullable().optional(),
  /** 约期：这一天之前不进抽取，当天强制进清单；带时间就钉在那一刻。 */
  dueDate: localDateSchema.nullable().optional(),
  dueTime: hhmmSchema.nullable().optional(),
  /** 逾期次数：过了约期还没做，每过一天 +1（按 24:00 结算）。 */
  overdueCount: z.number().int().min(0).optional(),
  /** 最近一次被计逾期的那天，保证同一天只加一次。 */
  overdueCountedOn: localDateSchema.nullable().optional(),
  order: z.number().int().min(0).default(0),
  lastTouchedAt: isoTimestampSchema,
  /** FR-70：最近一次被「换一条 / 放回库里」换掉的时间，给 AI 提示词当负反馈。 */
  lastRejectedAt: isoTimestampSchema.nullable().default(null),
  createdAt: isoTimestampSchema,
  updatedAt: isoTimestampSchema,
  archivedAt: isoTimestampSchema.nullable().default(null),
}).refine((value) => isCycleWeekdayValid(value.cycle, value.cycleWeekday), {
  message: '每周固定项需要指定周几，其余周期不能带周几',
  path: ['cycleWeekday'],
}).refine((value) => value.fixedTime === null || value.kind === 'routine', {
  message: '只有每日固定项可以设固定时间',
  path: ['fixedTime'],
}).refine((value) => value.dueTime === null || value.dueDate !== null, {
  message: '约期时间需要先选日期',
  path: ['dueTime'],
});
export type Task = z.infer<typeof taskSchema>;

export const createTaskInputSchema = z.object({
  parentId: z.string().min(1).nullable().default(null),
  title: z.string().min(1, '标题不能为空').max(200, '标题最多 200 字'),
  note: z.string().default(''),
  url: httpUrlSchema.nullable().optional(),
  kind: taskKindSchema,
  tags: tagsInputSchema.default([]),
  weight: taskWeightSchema.default('medium'),
  cycle: cycleSchema.nullable().default(null),
  cycleWeekday: cycleWeekdaySchema.nullable().default(null),
  cycleWeekdays: z.array(cycleWeekdaySchema).default([]),
  estimatedMinutes: z.number({ error: '预估分钟需为正整数' }).int('预估分钟需为正整数').positive('预估分钟需为正整数').nullable().default(null),
  fixedTime: hhmmSchema.nullable().default(null),
  category: z.string().trim().max(20, '分类最多 20 字').nullable().optional(),
  dueDate: localDateSchema.nullable().default(null),
  dueTime: hhmmSchema.nullable().default(null),
});
export type CreateTaskInput = z.input<typeof createTaskInputSchema>;

export const updateTaskInputSchema = z.object({
  title: z.string().min(1, '标题不能为空').max(200, '标题最多 200 字').optional(),
  note: z.string().optional(),
  url: httpUrlSchema.nullable().optional(),
  tags: tagsInputSchema.optional(),
  weight: taskWeightSchema.optional(),
  cycle: cycleSchema.nullable().optional(),
  cycleWeekday: cycleWeekdaySchema.nullable().optional(),
  cycleWeekdays: z.array(cycleWeekdaySchema).optional(),
  estimatedMinutes: z.number({ error: '预估分钟需为正整数' }).int('预估分钟需为正整数').positive('预估分钟需为正整数').nullable().optional(),
  fixedTime: hhmmSchema.nullable().optional(),
  category: z.string().trim().max(20, '分类最多 20 字').nullable().optional(),
  dueDate: localDateSchema.nullable().optional(),
  dueTime: hhmmSchema.nullable().optional(),
});
export type UpdateTaskInput = z.input<typeof updateTaskInputSchema>;

export const setProgressInputSchema = z.object({
  progress: z.number().int().min(0, '进度需在 0～100 之间').max(100, '进度需在 0～100 之间'),
});
export type SetProgressInput = z.infer<typeof setProgressInputSchema>;

export const toggleSubtaskInputSchema = z.object({
  done: z.boolean(),
});
export type ToggleSubtaskInput = z.infer<typeof toggleSubtaskInputSchema>;
