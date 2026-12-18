import { describe, expect, it } from 'vitest';
import { chineseDateLabel, isoWeekNumber } from '../src/app/dateLabel';

describe('日期标签', () => {
  it('2026-12-18 是周五第 51 周', () => {
    expect(chineseDateLabel('2026-12-18')).toBe('12月18日 周五 · 第 51 周');
  });

  it('跨年周按 ISO 归到上一年', () => {
    expect(isoWeekNumber(new Date('2026-01-01T00:00:00Z'))).toBe(1);
    expect(isoWeekNumber(new Date('2026-12-31T00:00:00Z'))).toBe(53);
    expect(isoWeekNumber(new Date('2027-01-01T00:00:00Z'))).toBe(53);
  });

  it('单数月日不补零', () => {
    expect(chineseDateLabel('2026-01-05')).toBe('1月5日 周一 · 第 2 周');
  });
});
