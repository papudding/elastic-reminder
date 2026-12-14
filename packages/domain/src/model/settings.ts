import { z } from 'zod';
import { DRAW_COUNT_MAX, DRAW_COUNT_MIN, REVIEW_NODES, SKIP_SUGGEST_THRESHOLD, STALE_FREEZE_DAYS, STALE_REMIND_DAYS } from '../constants.js';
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
  /** 排布窗口：工作日起点、周末起点、午休起止，都可以在设置里改。 */
  windowStartWorkday: hhmmSchema.default('09:00'),
  windowStartWeekend: hhmmSchema.default('10:00'),
  lunchStart: hhmmSchema.default('12:00'),
  lunchEnd: hhmmSchema.default('14:00'),
  reviewNodes: z.array(hhmmSchema).default([...REVIEW_NODES]),
  notificationsEnabled: z.boolean().default(true),
  staleRemindDays: z.number().int().positive().default(STALE_REMIND_DAYS),
  staleFreezeDays: z.number().int().positive().default(STALE_FREEZE_DAYS),
  /** FR-34：近 30 天隐藏次数达到该值时提示降级进弹性库。 */
  skipSuggestThreshold: z
    .number()
    .int('跳过次数阈值需为 1～30 的整数')
    .min(1, '跳过次数阈值需为 1～30 的整数')
    .max(30, '跳过次数阈值需为 1～30 的整数')
    .default(SKIP_SUGGEST_THRESHOLD),
});
export type Settings = z.infer<typeof settingsSchema>;
