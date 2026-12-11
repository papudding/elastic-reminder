import { describe, expect, it } from 'vitest';
import { localDateSchema } from '../src/model/index.js';

describe('localDateSchema', () => {
  it('接受真实存在的日期', () => {
    for (const value of ['2026-12-11', '2024-02-29', '0000-01-01', '9999-12-31']) {
      expect(localDateSchema.parse(value)).toBe(value);
    }
  });

  it('拒绝格式不对的日期', () => {
    expect(() => localDateSchema.parse('2026/12/11')).toThrow();
    expect(() => localDateSchema.parse('2026-1-1')).toThrow();
  });

  it('拒绝日历上不存在的日期', () => {
    for (const value of ['2026-13-01', '2026-00-10', '2026-02-30', '2026-02-29']) {
      expect(() => localDateSchema.parse(value)).toThrow();
    }
  });
});
