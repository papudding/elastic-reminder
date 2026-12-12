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
});
export type BusyBlock = z.infer<typeof busyBlockSchema>;

export const createBusyBlockInputSchema = busyBlockSchema.omit({ id: true });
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
