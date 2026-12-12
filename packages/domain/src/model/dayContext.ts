import { z } from 'zod';
import { dayCycleSchema } from './task.js';
import { hhmmSchema, localDateSchema } from './common.js';

export const dayTypeSchema = z.enum(['workday', 'weekend']);
export type DayType = z.infer<typeof dayTypeSchema>;

export const busyBlockSchema = z.object({
  id: z.string().min(1),
  start: hhmmSchema,
  end: hhmmSchema,
  label: z.string().default(''),
  note: z.string().default(''),
  /** 开始前几分钟推一条提醒；null 表示不提醒。 */
  remindMinutes: z.number().int().min(0).max(120).nullable().default(null),
  /** 全天日程：只在列表里出现，不占排布时段。 */
  allDay: z.boolean().default(false),
  /** 暂停这条日程的提醒（日程本身照旧占用时间）。 */
  remindPaused: z.boolean().default(false),
  /** calendar = 日历同步进来的，--clean 只清这类。 */
  source: z.enum(['manual', 'calendar']).default('manual'),
});
export type BusyBlock = z.infer<typeof busyBlockSchema>;

export const createBusyBlockInputSchema = busyBlockSchema.omit({ id: true });
export const updateBusyBlockInputSchema = createBusyBlockInputSchema.partial();
export type UpdateBusyBlockInput = z.input<typeof updateBusyBlockInputSchema>;
export type CreateBusyBlockInput = z.input<typeof createBusyBlockInputSchema>;

export const dayContextSchema = z.object({
  date: localDateSchema,
  dayType: dayTypeSchema,
  busyBlocks: z.array(busyBlockSchema).default([]),
  cycleOverride: dayCycleSchema.nullable().default(null),
});
export type DayContext = z.infer<typeof dayContextSchema>;

export const setDayTypeInputSchema = z.object({
  dayType: dayTypeSchema,
});
export type SetDayTypeInput = z.infer<typeof setDayTypeInputSchema>;

export const setCycleOverrideInputSchema = z.object({
  override: dayCycleSchema.nullable(),
});
export type SetCycleOverrideInput = z.infer<typeof setCycleOverrideInputSchema>;
