import { z } from 'zod';

export const localDatePattern = /^\d{4}-\d{2}-\d{2}$/;
export const hhmmPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isoTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const localDateSchema = z.string().regex(localDatePattern, '日期需为 YYYY-MM-DD');
export const hhmmSchema = z.string().regex(hhmmPattern, '时间需为 HH:mm');
export const isoTimestampSchema = z.string().regex(isoTimestampPattern, '时间戳需为 ISO 8601');
