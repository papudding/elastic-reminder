import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ROUTINE_STATUS_LABELS,
  ROUTINE_TODAY_STATUS_LABELS,
  formatCheckinRate,
  formatCheckinTime,
} from '../src/app/routineCheckins';

function localIso(hours: number, minutes: number): string {
  return new Date(2026, 11, 24, hours, minutes, 0, 0).toISOString();
}

describe('固定项打卡展示纯函数', () => {
  it('打卡率格式化：null 显示破折号，正常值补百分号', () => {
    expect(formatCheckinRate(67)).toBe('67%');
    expect(formatCheckinRate(0)).toBe('0%');
    expect(formatCheckinRate(100)).toBe('100%');
    expect(formatCheckinRate(null)).toBe('—');
  });

  it('状态标签映射与契约逐字一致', () => {
    expect(ROUTINE_STATUS_LABELS).toEqual({
      completed: '已打卡',
      skipped: '已跳过',
      pending: '今日待打卡',
      missed: '未打卡',
    });
    expect(ROUTINE_TODAY_STATUS_LABELS).toEqual({
      completed: '已打卡',
      skipped: '已跳过',
      pending: '今日待打卡',
      missed: '未打卡',
      not_scheduled: '今日未投放',
    });
  });

  it('打卡时间取本地 24 小时制并两位补零；非法输入不回显原文', () => {
    expect(formatCheckinTime(localIso(0, 5))).toBe('00:05');
    expect(formatCheckinTime(localIso(8, 15))).toBe('08:15');
    expect(formatCheckinTime(localIso(23, 59))).toBe('23:59');
    for (const invalid of ['not-a-date', '', '2026-99-99T99:99:99Z']) {
      expect(formatCheckinTime(invalid)).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
    }
  });
});

describe('统计页固定项打卡接线守护', () => {
  const source = readFileSync(new URL('../src/pages/StatsPage.tsx', import.meta.url), 'utf8');

  it('内层页签包含固定项打卡，范围按钮与空态文案齐全', () => {
    expect(source).toContain('固定项打卡');
    expect(source).toContain('近 {option} 天');
    expect(source).toContain('近 {routineRange} 天没有固定项打卡记录');
    expect(source).toContain('ROUTINE_TODAY_STATUS_LABELS');
  });

  it('固定项读取带序号与页签/范围归属检查，且不占用周范围待补读槽', () => {
    expect(source).toContain('routineSeqRef');
    expect(source).toContain("tabRef.current !== 'routines'");
    expect(source).toContain('routineRangeRef.current !== requestedRange');
    expect(source).toContain('container.stats.routineCheckins(localDate(), requestedRange)');
  });

  it('固定项页签隐藏页顶周范围与旧刷新错误条，错误条改挂 routineError', () => {
    expect(source).toContain("tab !== 'routines'");
    expect(source).toContain("message={tab === 'routines' ? null : refreshError}");
    expect(source).toContain('message={routineError}');
  });
});
