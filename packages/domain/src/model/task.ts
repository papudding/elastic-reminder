import { z } from 'zod';
import { isoTimestampSchema } from './common.js';

export const taskKindSchema = z.enum(['flexible', 'routine']);
export type TaskKind = z.infer<typeof taskKindSchema>;

export const taskStatusSchema = z.enum(['pool', 'today', 'done', 'archived', 'frozen']);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskWeightSchema = z.enum(['light', 'medium', 'heavy']);
export type TaskWeight = z.infer<typeof taskWeightSchema>;

export const cycleSchema = z.enum(['daily', 'weekday', 'weekend']);
export type Cycle = z.infer<typeof cycleSchema>;

export const taskSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().min(1).nullable(),
  title: z.string().min(1).max(200),
  note: z.string().default(''),
  kind: taskKindSchema,
  tags: z.array(z.string().min(1)).default([]),
  weight: taskWeightSchema.default('medium'),
  progress: z.number().int().min(0).max(100).default(0),
  status: taskStatusSchema.default('pool'),
  cycle: cycleSchema.nullable().default(null),
  estimatedMinutes: z.number({ error: '预估分钟需为正整数' }).int('预估分钟需为正整数').positive('预估分钟需为正整数').nullable().default(null),
  order: z.number().int().min(0).default(0),
  lastTouchedAt: isoTimestampSchema,
  createdAt: isoTimestampSchema,
  updatedAt: isoTimestampSchema,
  archivedAt: isoTimestampSchema.nullable().default(null),
});
export type Task = z.infer<typeof taskSchema>;

export const createTaskInputSchema = z.object({
  parentId: z.string().min(1).nullable().default(null),
  title: z.string().min(1, '标题不能为空').max(200, '标题最多 200 字'),
  note: z.string().default(''),
  kind: taskKindSchema,
  tags: z.array(z.string().min(1)).default([]),
  weight: taskWeightSchema.default('medium'),
  cycle: cycleSchema.nullable().default(null),
  estimatedMinutes: z.number({ error: '预估分钟需为正整数' }).int('预估分钟需为正整数').positive('预估分钟需为正整数').nullable().default(null),
});
export type CreateTaskInput = z.input<typeof createTaskInputSchema>;

export const updateTaskInputSchema = z.object({
  title: z.string().min(1, '标题不能为空').max(200, '标题最多 200 字').optional(),
  note: z.string().optional(),
  tags: z.array(z.string().min(1)).optional(),
  weight: taskWeightSchema.optional(),
  cycle: cycleSchema.nullable().optional(),
  estimatedMinutes: z.number({ error: '预估分钟需为正整数' }).int('预估分钟需为正整数').positive('预估分钟需为正整数').nullable().optional(),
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
