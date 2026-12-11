import { describe, expect, it } from 'vitest';
import { daysBefore } from '../src/app/format';

describe('daysBefore', () => {
  it('按天数往前推', () => {
    expect(daysBefore('2026-12-11', 30)).toBe('2026-11-11');
    expect(daysBefore('2026-12-11', 0)).toBe('2026-12-11');
  });

  it('跨月跨年正确', () => {
    expect(daysBefore('2026-01-05', 10)).toBe('2025-12-26');
  });
});
