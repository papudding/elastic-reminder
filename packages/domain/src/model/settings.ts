import { z } from 'zod';
import {
  CLOSING_NODE,
  DRAW_COUNT_MAX,
  DRAW_COUNT_MIN,
  REVIEW_NODES,
  SKIP_SUGGEST_THRESHOLD,
  STALE_FREEZE_DAYS,
  STALE_REMIND_DAYS,
} from '../constants.js';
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
  /** 收官时间：到点把未完成的全部留库、没打卡的固定项收起。 */
  closingTime: hhmmSchema.default(CLOSING_NODE),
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

export interface SettingsMigration {
  settings: Settings;
  /** 读到了旧结构并补了 closingTime（或清掉了被收官覆盖的节点），需要写回。 */
  migrated: boolean;
}

/**
 * 旧设置把 22:00 / 23:59 当回顾节点用；现在收官时间是独立字段。
 * 没有 closingTime 时，取节点表里最晚的 22:00 及之后节点当收官，这些节点从回顾表移除。
 */
export function migrateSettings(raw: unknown): SettingsMigration {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const parsed = settingsSchema.parse(source);

  if (source.closingTime !== undefined) {
    const reviewNodes = parsed.reviewNodes.filter((node) => node < parsed.closingTime);
    return {
      settings: settingsSchema.parse({ ...parsed, reviewNodes }),
      migrated: reviewNodes.length !== parsed.reviewNodes.length,
    };
  }

  const late = parsed.reviewNodes.filter((node) => node >= CLOSING_NODE).sort();
  const closingTime = late.at(-1) ?? CLOSING_NODE;
  return {
    settings: settingsSchema.parse({
      ...parsed,
      closingTime,
      // 旧模型里 22:00 之后都是「想晚点收官」的节点，统一收进 closingTime。
      reviewNodes: parsed.reviewNodes.filter((node) => node < CLOSING_NODE),
    }),
    migrated: true,
  };
}

/** 收官时间必须晚于所有回顾节点；返回 null 表示合法。 */
export function closingTimeIssue(settings: Settings): string | null {
  if (settings.closingTime <= '09:00') {
    return '收官时间要晚于 09:00';
  }
  if (settings.reviewNodes.some((node) => node >= settings.closingTime)) {
    return '收官时间要晚于所有回顾节点';
  }
  return null;
}
