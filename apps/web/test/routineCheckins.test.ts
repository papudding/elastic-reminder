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
  const page = readFileSync(new URL('../src/pages/StatsPage.tsx', import.meta.url), 'utf8');
  const controller = readFileSync(
    new URL('../src/app/routineCheckinsController.ts', import.meta.url),
    'utf8',
  );
  const panel = readFileSync(
    new URL('../src/components/RoutineCheckinsPanel.tsx', import.meta.url),
    'utf8',
  );

  it('内层页签包含固定项打卡，范围按钮与空态文案齐全', () => {
    expect(page).toContain('固定项打卡');
    expect(page).toContain('近 {option} 天');
    expect(page).toContain('<RoutineCheckinsPanel');
    expect(panel).toContain('近 {range} 天没有固定项打卡记录');
    expect(panel).toContain('ROUTINE_TODAY_STATUS_LABELS');
  });

  it('固定项读取在发起时捕获日期/范围/页签，并统一用四步写回守卫（成功与失败各一次）', () => {
    const startRead = extract(controller, 'const startRead = (', 'const begin = (');
    expect(startRead).toContain('seq += 1');
    expect(startRead).toContain('requestedDate');
    expect(startRead).toContain("startedOnRoutinesTab: deps.currentTab() === 'routines'");
    expect(startRead).not.toContain('deps.readReport');
    expect(page).toContain('container.stats.routineCheckins(requestedDate, requestedRange)');

    const readRoutines = extract(controller, 'const readRoutines = async (', 'const startRead = (');
    expect(readRoutines.match(/writeBackAllowed\(/g) ?? []).toHaveLength(2);
    expect(readRoutines).toContain('deps.readReport(requestedDate, requestedRange)');
    expect(readRoutines).toContain('report = nextReport');
    expect(readRoutines).toContain('error = null');
    expect(readRoutines).toContain('loading = false');
    expect(readRoutines).toContain('error = deps.formatError(reason)');

    const writeBack = extract(controller, 'const writeBackAllowed = (', 'const readRoutines = async (');
    expect(writeBack).toContain('shouldWriteBackRoutineRead({');
    expect(writeBack).toContain('latestSeq: seq');
    expect(writeBack).toContain('readDate: read.requestedDate');
    expect(writeBack).toContain('currentDate: deps.localDate()');
    expect(writeBack).toContain('readRange: read.requestedRange');
    expect(writeBack).toContain('currentRange: range');
    expect(writeBack).toContain('startedOnRoutinesTab: read.startedOnRoutinesTab');
    expect(writeBack).toContain('currentTab: deps.currentTab()');
  });

  it('固定项页签只在选中时启动本地日期观察器，日期变化与恢复可见共用自动刷新入口', () => {
    expect(page).toContain('createLocalDateWatcher');
    expect(page).toContain("if (tab !== 'routines')");
    expect(page).toContain(
      'onDateChange: (nextDate) => routineController.triggerAutoRefresh(nextDate)',
    );
    expect(page).toContain(
      'onVisible: (currentDate) => routineController.triggerAutoRefresh(currentDate)',
    );
    expect(page).toContain('watcher.start()');
    expect(page).toContain('return () => watcher.stop()');
  });

  it('自动刷新按触发条件直读，不重置范围/不经过读锁/不触发写操作', () => {
    const triggerBlock = extract(controller, 'const triggerAutoRefresh = (', 'const leave = (');
    expect(triggerBlock).toContain('shouldTriggerRoutineAutoRefresh({');
    expect(triggerBlock).toContain('reportToday: report?.today ?? null');
    expect(triggerBlock).toContain('tab: deps.currentTab()');
    expect(triggerBlock).toContain('visible: deps.isVisible()');
    expect(triggerBlock).toContain('startRead(range, currentDate)');
    expect(triggerBlock).not.toContain('runRead(');
    expect(triggerBlock).not.toContain('runLatestRead(');
    expect(triggerBlock).not.toContain('bump(');
    expect(triggerBlock).not.toContain('deps.readReport');
    expect(triggerBlock).not.toContain('range = ');
    expect(triggerBlock).not.toContain('report = ');
    expect(triggerBlock).not.toContain('error = ');
    expect(triggerBlock.match(/loading = true/g) ?? []).toHaveLength(1);
    expect(triggerBlock).toContain('if (report === null && error === null)');
  });

  it('进入页签/切换范围与重读保留原有加载与内容语义，离开页签同步自增序号并清空状态', () => {
    const beginBlock = extract(controller, 'const begin = (', 'const selectRange = (');
    expect(beginBlock).toContain('range = nextRange');
    expect(beginBlock).toContain('report = null');
    expect(beginBlock).toContain('error = null');
    expect(beginBlock).toContain('loading = true');
    expect(beginBlock).toContain('void startRead(nextRange)');

    const selectRangeBlock = extract(controller, 'const selectRange = (', 'const reread = (');
    expect(selectRangeBlock).toContain(
      "if (deps.currentTab() !== 'routines' || range === nextRange)",
    );
    expect(selectRangeBlock).toContain('begin(nextRange)');

    const rereadBlock = extract(controller, 'const reread = (', 'const triggerAutoRefresh = (');
    expect(rereadBlock).toContain('if (report === null && error === null)');
    expect(rereadBlock).toContain('return startRead(requestedRange)');
    expect(rereadBlock).not.toContain('report = null');
    expect(rereadBlock).not.toContain('error = null');

    const leaveBlock = extract(controller, 'const leave = (', 'const subscribe = (');
    expect(leaveBlock).toContain('seq += 1');
    expect(leaveBlock).toContain('report = null');
    expect(leaveBlock).toContain('error = null');
    expect(leaveBlock).toContain('loading = false');

    expect(page).toContain('routineController.begin(7)');
    expect(page).toContain('routineController.leave()');
  });

  it('固定项页签隐藏页顶周范围与旧刷新错误条，错误条改挂 routineError', () => {
    expect(page).toContain("tab !== 'routines'");
    expect(page).toContain("message={tab === 'routines' ? null : refreshError}");
    expect(panel).toContain('RefreshErrorNotice');
    expect(panel).toContain('message={error}');
  });
});
