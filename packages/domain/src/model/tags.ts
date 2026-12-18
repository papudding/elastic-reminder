import { z } from 'zod';

/** 单个标签最多 20 字，一条任务最多 10 个标签，与外部接口的上限一致。 */
export const TAG_MAX_LENGTH = 20;
export const TAG_MAX_COUNT = 10;

/** 工作 / 个人是系统标签：存英文 key，界面显示中文。 */
export const SYSTEM_TAG_LABELS: Record<string, string> = {
  work: '工作',
  personal: '个人',
};

const SYSTEM_TAG_ALIASES: Record<string, string> = {
  工作: 'work',
  个人: 'personal',
  work: 'work',
  personal: 'personal',
};

/**
 * 标签统一口径：去首尾空白、去掉开头的 #、连续空白折叠成一个空格；
 * 工作 / 个人（含中英文写法）落到系统 key；空标签返回 null。
 */
export function normalizeTag(raw: string): string | null {
  const stripped = raw
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped === '') {
    return null;
  }
  const alias = SYSTEM_TAG_ALIASES[stripped] ?? SYSTEM_TAG_ALIASES[stripped.toLowerCase()];
  return alias ?? stripped;
}

/** 去重按大小写不敏感；保留第一次出现的写法与顺序。 */
export function normalizeTags(raw: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const tag = normalizeTag(item);
    if (tag === null) {
      continue;
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(tag);
  }
  return result;
}

/** 界面统一用中文名显示系统标签；自定义标签原样显示。 */
export function tagLabel(tag: string): string {
  return SYSTEM_TAG_LABELS[tag] ?? tag;
}

/** 写入入口：先校验单条，再去重，最后卡 10 个。 */
export const tagsInputSchema = z
  .array(
    z
      .string({ error: '标签需为文字' })
      .trim()
      .min(1, '标签不能为空')
      .max(TAG_MAX_LENGTH, `标签最多 ${TAG_MAX_LENGTH} 字`),
  )
  .transform(normalizeTags)
  .refine((tags) => tags.length <= TAG_MAX_COUNT, {
    message: `最多 ${TAG_MAX_COUNT} 个标签`,
  });

/** 读库：历史数据超过上限也照样读，只去重，不因为标签卡住整条任务。 */
export const storedTagsSchema = z.array(z.string()).transform(normalizeTags);
