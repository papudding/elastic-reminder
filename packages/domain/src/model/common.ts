import { z } from 'zod';

export const localDatePattern = /^\d{4}-\d{2}-\d{2}$/;
export const hhmmPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isoTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const localDateSchema = z
  .string()
  .regex(localDatePattern, '日期需为 YYYY-MM-DD')
  .refine(isRealDate, '日期不存在');
export const hhmmSchema = z.string().regex(hhmmPattern, '时间需为 HH:mm');
export const isoTimestampSchema = z.string().regex(isoTimestampPattern, '时间戳需为 ISO 8601');

/** 格式对但日历上不存在（如 2026-02-30）的日期要挡掉，否则会写进计划表。 */
function isRealDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
