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

function extract(source: string, startText: string, endText: string): string {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start === -1 ? 0 : start);
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`未找到片段：${startText} .. ${endText}`);
  }
  return source.slice(start, end);
}

describe('统计页固定项打卡接线守护', () => {
  const source = readFileSync(new URL('../src/pages/StatsPage.tsx', import.meta.url), 'utf8');

  it('内层页签包含固定项打卡，范围按钮与空态文案齐全', () => {
    expect(source).toContain('固定项打卡');
    expect(source).toContain('近 {option} 天');
    expect(source).toContain('近 {routineRange} 天没有固定项打卡记录');
    expect(source).toContain('ROUTINE_TODAY_STATUS_LABELS');
  });

  it('固定项读取在发起时捕获日期/范围/页签，并统一用四步写回守卫（成功与失败各一次）', () => {
    const startRead = extract(
      source,
      'const startRoutineRead = useCallback(',
      'const beginRoutineRead = useCallback(',
    );
    expect(startRead).toContain('const seq = routineSeqRef.current + 1');
    expect(startRead).toContain('requestedDate');
    expect(startRead).toContain("startedOnRoutinesTab: tabRef.current === 'routines'");
    expect(startRead).not.toContain('container.stats.routineCheckins');
    expect(source).toContain('container.stats.routineCheckins(requestedDate, requestedRange)');

    const readRoutines = extract(
      source,
      'const readRoutines = useCallback(',
      'const startRoutineRead = useCallback(',
    );
    expect(readRoutines.match(/shouldWriteBackRoutineRead\(/g) ?? []).toHaveLength(2);
    expect(readRoutines).toContain('readDate: requestedDate');
    expect(readRoutines).toContain('currentDate: localDate()');
    expect(readRoutines).toContain('readRange: requestedRange');
    expect(readRoutines).toContain('currentRange: routineRangeRef.current');
    expect(readRoutines).toContain('startedOnRoutinesTab');
    expect(readRoutines).toContain('currentTab: tabRef.current');
    expect(readRoutines).toContain('latestSeq: routineSeqRef.current');
    expect(readRoutines).toContain('applyRoutineError(toUserMessage(reason))');
  });

  it('固定项页签只在选中时启动本地日期观察器，日期变化与恢复可见共用自动刷新入口', () => {
    expect(source).toContain('createLocalDateWatcher');
    expect(source).toContain("if (tab !== 'routines')");
    expect(source).toContain('onDateChange: (nextDate) => triggerAutoRefresh(nextDate)');
    expect(source).toContain('onVisible: (currentDate) => triggerAutoRefresh(currentDate)');
    expect(source).toContain('watcher.start()');
    expect(source).toContain('return () => watcher.stop()');
  });

  it('自动刷新按触发条件直读，不重置范围/不经过读锁/不触发写操作', () => {
    const triggerBlock = extract(
      source,
      'const triggerAutoRefresh = useCallback(',
      'const selectTab = useCallback(',
    );
    expect(triggerBlock).toContain('shouldTriggerRoutineAutoRefresh({');
    expect(triggerBlock).toContain('reportToday: routineReportRef.current?.today ?? null');
    expect(triggerBlock).toContain('tab: tabRef.current');
    expect(triggerBlock).toContain('startRoutineRead(routineRangeRef.current, currentDate)');
    expect(triggerBlock).not.toContain('runRead(');
    expect(triggerBlock).not.toContain('runLatestRead(');
    expect(triggerBlock).not.toContain('setRoutineRange');
    expect(triggerBlock).not.toContain('applyRoutineReport(null)');
    expect(triggerBlock).not.toContain('applyRoutineError(null)');
    expect(triggerBlock).not.toContain('bump(');
    expect(triggerBlock.match(/setRoutineLoading\(/g) ?? []).toHaveLength(1);
    expect(triggerBlock).toContain(
      'if (routineReportRef.current === null && routineErrorRef.current === null)',
    );
  });

  it('进入页签/切换范围与重读保留原有加载与内容语义，离开页签同步自增序号并清空状态', () => {
    const beginBlock = extract(
      source,
      'const beginRoutineRead = useCallback(',
      'const rereadRoutines = useCallback(',
    );
    expect(beginBlock).toContain('setRoutineRange(nextRange)');
    expect(beginBlock).toContain('applyRoutineReport(null)');
    expect(beginBlock).toContain('applyRoutineError(null)');
    expect(beginBlock).toContain('setRoutineLoading(true)');
    expect(beginBlock).toContain('void startRoutineRead(nextRange)');

    const rereadBlock = extract(
      source,
      'const rereadRoutines = useCallback(',
      'const triggerAutoRefresh = useCallback(',
    );
    expect(rereadBlock).toContain(
      'if (routineReportRef.current === null && routineErrorRef.current === null)',
    );
    expect(rereadBlock).toContain('return startRoutineRead(requestedRange)');
    expect(rereadBlock).not.toContain('applyRoutineReport(null)');
    expect(rereadBlock).not.toContain('applyRoutineError(null)');

    const selectTabBlock = extract(
      source,
      'const selectTab = useCallback(',
      'const selectRoutineRange = useCallback(',
    );
    expect(selectTabBlock).toContain('routineSeqRef.current += 1');
    expect(selectTabBlock).toContain('applyRoutineReport(null)');
    expect(selectTabBlock).toContain('applyRoutineError(null)');
    expect(selectTabBlock).toContain('setRoutineLoading(false)');
  });

  it('固定项页签隐藏页顶周范围与旧刷新错误条，错误条改挂 routineError', () => {
    expect(source).toContain("tab !== 'routines'");
    expect(source).toContain("message={tab === 'routines' ? null : refreshError}");
    expect(source).toContain('message={routineError}');
  });
});
