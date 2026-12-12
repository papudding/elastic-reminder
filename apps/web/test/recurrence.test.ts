import { describe, expect, it } from 'vitest';
import { shiftDays, weekdayOf, weeklyOccurrences } from '../src/app/recurrence';

describe('weekdayOf', () => {
  it('按周日记 0', () => {
    expect(weekdayOf('2026-12-13')).toBe(0);
    expect(weekdayOf('2026-12-14')).toBe(1);
    expect(weekdayOf('2026-12-19')).toBe(6);
  });
});

describe('weeklyOccurrences', () => {
  it('从周一起挑一三五，8 周共 24 次', () => {
    const dates = weeklyOccurrences('2026-12-14', [1, 3, 5]);
    expect(dates).toHaveLength(24);
    expect(dates[0]).toBe('2026-12-14');
    expect(dates[1]).toBe('2026-12-16');
    expect(dates[23]).toBe('2027-02-05');
  });

  it('起点不匹配就从下一次开始', () => {
    const dates = weeklyOccurrences('2026-12-13', [1], 1);
    expect(dates).toEqual(['2026-12-14']);
  });

  it('没选周几就一条都不生成', () => {
    expect(weeklyOccurrences('2026-12-14', [], 8)).toEqual([]);
  });

  it('跨月不掉日', () => {
    expect(shiftDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
