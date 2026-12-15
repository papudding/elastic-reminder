import { z } from 'zod';
import { hhmmSchema, isoTimestampSchema, localDateSchema } from './common.js';

export const todayEntrySourceSchema = z.enum(['routine', 'draw', 'manual']);
export type TodayEntrySource = z.infer<typeof todayEntrySourceSchema>;

export const timeSlotSchema = z.object({
  start: hhmmSchema,
  end: hhmmSchema,
});
export type TimeSlot = z.infer<typeof timeSlotSchema>;

export const todayEntrySchema = z.object({
  id: z.string().min(1),
  date: localDateSchema,
  taskId: z.string().min(1),
  source: todayEntrySourceSchema,
  order: z.number().int().min(0).default(0),
  recommendedSlot: timeSlotSchema.nullable().default(null),
  /** FR-73：自动排布当时给的时段；用户改过之后仍保留，用来算「预估 vs 实际」的偏差。 */
  suggestedSlot: timeSlotSchema.nullable().default(null),
  /** FR-74：用户明确忽略建议时段后，不再自动排入。 */
  slotIgnored: z.boolean().default(false),
  /** FR-70：AI 抽取建议给的一句话理由；规则抽取时为空字符串。 */
  aiReason: z.string().default(''),
  completedAt: isoTimestampSchema.nullable().default(null),
  /** FR-34：当天被手动隐藏的固定项；条目留在计划里，避免重新投放时复活。 */
  skippedAt: isoTimestampSchema.nullable().default(null),
  /** 收官或「今日完成」收起的固定项；保留条目让旧页面仍能打卡，且不会重新投放。 */
  closedAt: isoTimestampSchema.nullable().default(null),
  createdAt: isoTimestampSchema,
});
export type TodayEntry = z.infer<typeof todayEntrySchema>;

export const dayPlanSchema = z.object({
  date: localDateSchema,
  entries: z.array(todayEntrySchema).default([]),
});
export type DayPlan = z.infer<typeof dayPlanSchema>;
