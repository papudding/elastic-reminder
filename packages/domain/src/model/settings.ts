import { z } from 'zod';
import { DRAW_COUNT_MAX, DRAW_COUNT_MIN, REVIEW_NODES, STALE_FREEZE_DAYS, STALE_REMIND_DAYS } from '../constants.js';
import { hhmmSchema } from './common.js';

export const drawGranularitySchema = z.enum(['parent', 'subtask']);
export type DrawGranularity = z.infer<typeof drawGranularitySchema>;

export const drawEngineSchema = z.enum(['rule', 'ai']);
export type DrawEngine = z.infer<typeof drawEngineSchema>;

export const tagRatioSchema = z.object({
  work: z.number({ error: '比例需在 0～100% 之间' }).min(0, '比例需在 0～100% 之间').max(1, '比例需在 0～100% 之间'),
  personal: z.number({ error: '比例需在 0～100% 之间' }).min(0, '比例需在 0～100% 之间').max(1, '比例需在 0～100% 之间'),
});
export type TagRatio = z.infer<typeof tagRatioSchema>;

export const settingsSchema = z.object({
  drawCountMin: z.number().int().min(1, '抽取条数需在 1～5 之间').max(5, '抽取条数需在 1～5 之间').default(DRAW_COUNT_MIN),
  drawCountMax: z.number().int().min(1, '抽取条数需在 1～5 之间').max(5, '抽取条数需在 1～5 之间').default(DRAW_COUNT_MAX),
  drawGranularity: drawGranularitySchema.default('parent'),
  drawEngine: drawEngineSchema.default('rule'),
  workdayTagRatio: tagRatioSchema.default({ work: 0.7, personal: 0.3 }),
  weekendTagRatio: tagRatioSchema.default({ work: 0.3, personal: 0.7 }),
  reviewNodes: z.array(hhmmSchema).default([...REVIEW_NODES]),
  notificationsEnabled: z.boolean().default(true),
  staleRemindDays: z.number().int().positive().default(STALE_REMIND_DAYS),
  staleFreezeDays: z.number().int().positive().default(STALE_FREEZE_DAYS),
});
export type Settings = z.infer<typeof settingsSchema>;
