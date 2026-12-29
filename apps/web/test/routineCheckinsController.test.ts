import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RoutineCheckinReport, RoutineCheckinWindowDays } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { daysBefore, localDate } from '../src/app/format';
import {
  createLocalDateWatcher,
  type LocalDateWatcherDeps,
  type LocalDateWatcherHandlers,
  type LocalDateWatcher,
} from '../src/app/localDateWatcher';
import type { StatsTab } from '../src/app/routineAutoRefresh';
import {
  createRoutineCheckinsController,
  type RoutineCheckinsController,
} from '../src/app/routineCheckinsController';
import { RoutineCheckinsPanel } from '../src/components/RoutineCheckinsPanel';

function localTimestamp(hours: number, minutes: number): string {
  return new Date(2026, 11, 28, hours, minutes, 0, 0).toISOString();
}

function buildReport(
  today: string,
  windowDays: RoutineCheckinWindowDays,
  empty = false,
): RoutineCheckinReport {
  const from = daysBefore(today, windowDays - 1);
  if (empty) {
    return { today, from, to: today, windowDays, summaries: [], details: [] };
  }
  return {
    today,
    from,
    to: today,
    windowDays,
    summaries: [
      {
        taskId: 't-water',
        title: '喝水',
        dueDays: windowDays,
        completedDays: 5,
        missedDays: 1,
        completionRate: 83,
        todayStatus: 'pending',
      },
      {
        taskId: 't-stretch',
        title: '拉伸',
        dueDays: 3,
        completedDays: 2,
        missedDays: 1,
        completionRate: 67,
        todayStatus: 'not_scheduled',
      },
    ],
    details: [
      {
        date: today,
        taskId: 't-water',
        title: '喝水',
        status: 'pending',
        entryId: 'e-pending',
        completedAt: null,
      },
      {
        date: daysBefore(today, 1),
        taskId: 't-water',
        title: '喝水',
        status: 'completed',
        entryId: 'e-done',
        completedAt: localTimestamp(8, 15),
      },
    ],
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

interface PendingRead {
  date: string;
  range: RoutineCheckinWindowDays;
  gate: Deferred<RoutineCheckinReport>;
}

function createHarness(
  options: { date?: string; tab?: StatsTab; visible?: boolean } = {},
): {
  state: { date: string; tab: StatsTab; visible: boolean };
  pending: PendingRead[];
  routineCheckins: ReturnType<typeof vi.fn>;
  writes: { weeklyCompletion: ReturnType<typeof vi.fn>; revertEntry: ReturnType<typeof vi.fn> };
  controller: RoutineCheckinsController;
  resolveRead: (index: number, report: RoutineCheckinReport) => Promise<void>;
  rejectRead: (index: number, reason: unknown) => Promise<void>;
  panelHtml: () => string;
} {
  const state = {
    date: options.date ?? '2026-12-28',
    tab: options.tab ?? 'routines' as StatsTab,
    visible: options.visible ?? true,
  };
  const pending: PendingRead[] = [];
  const routineCheckins = vi.fn(
    (requestedDate: string, requestedRange: RoutineCheckinWindowDays) => {
      const gate = deferred<RoutineCheckinReport>();
      pending.push({ date: requestedDate, range: requestedRange, gate });
      return gate.promise;
    },
  );
  const writes = {
    weeklyCompletion: vi.fn(),
    revertEntry: vi.fn(),
  };
  const controller = createRoutineCheckinsController({
    readReport: (requestedDate, requestedRange) =>
      routineCheckins(requestedDate, requestedRange) as Promise<RoutineCheckinReport>,
    localDate: () => state.date,
    formatError: toUserMessage,
    isVisible: () => state.visible,
    currentTab: () => state.tab,
  });
  const resolveRead = async (index: number, report: RoutineCheckinReport): Promise<void> => {
    const item = pending[index];
    if (item === undefined) {
      throw new Error(`未找到第 ${index} 次读取`);
    }
    item.gate.resolve(report);
    await flush();
  };
  const rejectRead = async (index: number, reason: unknown): Promise<void> => {
    const item = pending[index];
    if (item === undefined) {
      throw new Error(`未找到第 ${index} 次读取`);
    }
    item.gate.reject(reason);
    await flush();
  };
  const panelHtml = (): string => {
    const snapshot = controller.getSnapshot();
    return renderToStaticMarkup(
      createElement(RoutineCheckinsPanel, {
        range: snapshot.range,
        report: snapshot.report,
        loading: snapshot.loading,
        error: snapshot.error,
      }),
    );
  };
  return { state, pending, routineCheckins, writes, controller, resolveRead, rejectRead, panelHtml };
}

interface ScheduledTimer {
  id: number;
  at: number;
  callback: () => void;
}

function createWiredHarness(options: { start?: Date } = {}) {
  const start = options.start ?? new Date(2026, 11, 28, 23, 59, 30, 0);
  const harness = createHarness({ date: localDate(start) });
  let nowMs = start.getTime();
  let nextTimerId = 1;
  const timers = new Map<number, ScheduledTimer>();
  const visibilityListeners = new Set<() => void>();
  const focusListeners = new Set<() => void>();

  const syncDate = (): void => {
    harness.state.date = localDate(new Date(nowMs));
  };

  const deps: LocalDateWatcherDeps = {
    now: () => new Date(nowMs),
    localDateOf: localDate,
    isVisible: () => harness.state.visible,
    setTimer: (callback, delayMs) => {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, { id, at: nowMs + delayMs, callback });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
    onVisibilityChange: (listener) => {
      visibilityListeners.add(listener);
      return () => {
        visibilityListeners.delete(listener);
      };
    },
    onFocus: (listener) => {
      focusListeners.add(listener);
      return () => {
        focusListeners.delete(listener);
      };
    },
  };

  const sortedTimers = (upTo: number): ScheduledTimer[] =>
    [...timers.values()]
      .filter((timer) => timer.at <= upTo)
      .sort((left, right) => left.at - right.at || left.id - right.id);

  const advanceTo = (target: Date): void => {
    const targetMs = target.getTime();
    for (;;) {
      const timer = sortedTimers(targetMs)[0];
      if (timer === undefined) {
        break;
      }
      timers.delete(timer.id);
      nowMs = Math.max(nowMs, timer.at);
      syncDate();
      timer.callback();
    }
    nowMs = targetMs;
    syncDate();
  };

  const advance = (ms: number): void => {
    advanceTo(new Date(nowMs + ms));
  };

  const setNow = (date: Date): void => {
    nowMs = date.getTime();
    syncDate();
  };

  const setVisible = (next: boolean): void => {
    harness.state.visible = next;
    [...visibilityListeners].forEach((listener) => listener());
  };

  const dispatchFocus = (): void => {
    [...focusListeners].forEach((listener) => listener());
  };

  const startWatcher = (handlers: Partial<LocalDateWatcherHandlers> = {}): LocalDateWatcher => {
    const watcher = createLocalDateWatcher(deps, {
      onDateChange: (nextDate) => {
        harness.controller.triggerAutoRefresh(nextDate);
        handlers.onDateChange?.(nextDate);
      },
      onVisible: (currentDate) => {
        harness.controller.triggerAutoRefresh(currentDate);
        handlers.onVisible?.(currentDate);
      },
    });
    watcher.start();
    return watcher;
  };

  return {
    ...harness,
    advance,
    advanceTo,
    setNow,
    setVisible,
    dispatchFocus,
    startWatcher,
    scheduledCount: () => timers.size,
  };
}

describe('固定项打卡读取编排与页面状态（TC-20 至 TC-48 可落地行为）', () => {
  it('TC-26/46：首读无报告无错误显示加载文案与骨架，成功后进入报告并显示今日状态/明细', async () => {
    const h = createHarness();
    h.controller.begin(7);
    expect(h.routineCheckins).toHaveBeenCalledTimes(1);
    expect(h.routineCheckins.mock.calls[0]).toEqual(['2026-12-28', 7]);

    let snapshot = h.controller.getSnapshot();
    expect(snapshot).toEqual({ range: 7, report: null, loading: true, error: null });
    let html = h.panelHtml();
    expect(html).toContain('正在读取固定项打卡记录…');
    expect(html).toContain('today-skeleton');
    expect(html).not.toContain('没有固定项打卡记录');

    const report = buildReport('2026-12-28', 7);
    await h.resolveRead(0, report);
    snapshot = h.controller.getSnapshot();
    expect(snapshot).toEqual({ range: 7, report, loading: false, error: null });

    html = h.panelHtml();
    expect(html).toContain('固定项打卡');
    expect(html).toContain('固定项汇总');
    expect(html).toContain('喝水');
    expect(html).toContain('今日待打卡');
    expect(html).toContain('拉伸');
    expect(html).toContain('今日未投放');
    expect(html).toContain('打卡率 83%');
    expect(html).toContain('打卡率 67%');
    expect(html).toContain('逐日明细');
    expect(html).toContain('2026-12-28');
    expect(html).toContain('08:15');
    expect(html).not.toContain('正在读取固定项打卡记录…');
    expect(html).not.toContain('today-skeleton');
  });

  it('TC-26/30/46：空报告替换加载态，显示「近 N 天没有固定项打卡记录」且不显示骨架', async () => {
    const h = createHarness();
    h.controller.begin(30);
    await h.resolveRead(0, buildReport('2026-12-28', 30, true));

    const snapshot = h.controller.getSnapshot();
    expect(snapshot.report?.summaries).toEqual([]);
    expect(snapshot.report?.details).toEqual([]);
    expect(snapshot.loading).toBe(false);
    expect(snapshot.error).toBeNull();

    const html = h.panelHtml();
    expect(html).toContain('近 30 天没有固定项打卡记录');
    expect(html).not.toContain('固定项汇总');
    expect(html).not.toContain('today-skeleton');
  });

  it('TC-28/45/46：首读失败显示现有错误转换文案与 role=alert，不显示加载占位；下一次恢复可重试并清错', async () => {
    const h = createHarness();
    h.controller.begin(7);
    await h.rejectRead(0, new Error('服务器不可用'));

    let snapshot = h.controller.getSnapshot();
    expect(snapshot).toEqual({
      range: 7,
      report: null,
      loading: false,
      error: '服务器不可用',
    });
    let html = h.panelHtml();
    expect(html).toContain('role="alert"');
    expect(html).toContain('服务器不可用');
    expect(html.indexOf('固定项打卡')).toBeLessThan(html.indexOf('role="alert"'));
    expect(html).not.toContain('正在读取固定项打卡记录…');
    expect(html).not.toContain('today-skeleton');

    // 无报告但有错误条：触发新读取时保留错误条且不置加载，成功后清除错误条。
    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    expect(h.routineCheckins).toHaveBeenCalledTimes(2);
    expect(h.routineCheckins.mock.calls[1]).toEqual(['2026-12-29', 7]);
    snapshot = h.controller.getSnapshot();
    expect(snapshot.loading).toBe(false);
    expect(snapshot.error).toBe('服务器不可用');

    await h.resolveRead(1, buildReport('2026-12-29', 7));
    snapshot = h.controller.getSnapshot();
    expect(snapshot.error).toBeNull();
    expect(snapshot.report?.today).toBe('2026-12-29');
    expect(h.panelHtml()).not.toContain('role="alert"');
  });

  it('TC-20 至 TC-23：跨午夜自动刷新保留旧报告与所选范围，不显示骨架；成功后替换为新日期报告', async () => {
    const h = createHarness();
    h.controller.begin(7);
    await h.resolveRead(0, buildReport('2026-12-28', 7));
    h.controller.selectRange(30);
    expect(h.routineCheckins.mock.calls[1]).toEqual(['2026-12-28', 30]);
    await h.resolveRead(1, buildReport('2026-12-28', 30));
    expect(h.controller.getSnapshot().range).toBe(30);

    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    expect(h.routineCheckins).toHaveBeenCalledTimes(3);
    expect(h.routineCheckins.mock.calls[2]).toEqual(['2026-12-29', 30]);

    let snapshot = h.controller.getSnapshot();
    expect(snapshot.range).toBe(30);
    expect(snapshot.report?.today).toBe('2026-12-28');
    expect(snapshot.loading).toBe(false);
    expect(snapshot.error).toBeNull();
    expect(h.state.tab).toBe('routines');

    let html = h.panelHtml();
    expect(html).toContain('喝水');
    expect(html).toContain('今日待打卡');
    expect(html).toContain('今日未投放');
    expect(html).not.toContain('正在读取固定项打卡记录…');
    expect(html).not.toContain('today-skeleton');

    const nextReport = buildReport('2026-12-29', 30);
    await h.resolveRead(2, nextReport);
    snapshot = h.controller.getSnapshot();
    expect(snapshot.report).toEqual(nextReport);
    expect(snapshot.report?.today).toBe('2026-12-29');
    expect(snapshot.range).toBe(30);
    expect(snapshot.loading).toBe(false);
    html = h.panelHtml();
    expect(html).toContain('2026-12-29');
    expect(html).toContain('今日待打卡');
    expect(html).toContain('今日未投放');
  });

  it('TC-24/25：自动刷新失败保留旧报告并显示错误条，下一次成功清除错误', async () => {
    const h = createHarness();
    h.controller.begin(7);
    await h.resolveRead(0, buildReport('2026-12-28', 7));

    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    await h.rejectRead(1, new Error('刷新失败'));

    let snapshot = h.controller.getSnapshot();
    expect(snapshot.report?.today).toBe('2026-12-28');
    expect(snapshot.loading).toBe(false);
    expect(snapshot.error).toBe('刷新失败');
    let html = h.panelHtml();
    expect(html).toContain('role="alert"');
    expect(html).toContain('刷新失败');
    expect(html).toContain('喝水');
    expect(html).not.toContain('today-skeleton');

    h.state.date = '2026-12-30';
    h.controller.triggerAutoRefresh('2026-12-30');
    expect(h.routineCheckins).toHaveBeenCalledTimes(3);
    await h.resolveRead(2, buildReport('2026-12-30', 7));
    snapshot = h.controller.getSnapshot();
    expect(snapshot.error).toBeNull();
    expect(snapshot.report?.today).toBe('2026-12-30');
    expect(h.panelHtml()).not.toContain('role="alert"');
  });

  it('自动刷新三种发起前状态：无报告无错误置加载，有报告或有错误条时保留现状', async () => {
    const fresh = createHarness();
    fresh.controller.triggerAutoRefresh('2026-12-28');
    expect(fresh.controller.getSnapshot().loading).toBe(true);
    expect(fresh.routineCheckins).toHaveBeenCalledTimes(1);

    const withReport = createHarness();
    withReport.controller.begin(7);
    await withReport.resolveRead(0, buildReport('2026-12-28', 7));
    withReport.state.date = '2026-12-29';
    withReport.controller.triggerAutoRefresh('2026-12-29');
    expect(withReport.controller.getSnapshot().loading).toBe(false);
    expect(withReport.controller.getSnapshot().report?.today).toBe('2026-12-28');

    const withError = createHarness();
    withError.controller.begin(7);
    await withError.rejectRead(0, new Error('失败'));
    withError.state.date = '2026-12-29';
    withError.controller.triggerAutoRefresh('2026-12-29');
    expect(withError.controller.getSnapshot().loading).toBe(false);
    expect(withError.controller.getSnapshot().error).toBe('失败');
  });

  it('TC-29/31：旧日期首读在途时跨午夜自动刷新接管，旧读取成功/失败都丢弃', async () => {
    const h = createHarness();
    h.controller.begin(7);
    expect(h.controller.getSnapshot().loading).toBe(true);

    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    expect(h.routineCheckins).toHaveBeenCalledTimes(2);
    expect(h.routineCheckins.mock.calls[1]).toEqual(['2026-12-29', 7]);
    expect(h.controller.getSnapshot().loading).toBe(true);

    await h.rejectRead(0, new Error('旧日期失败'));
    let snapshot = h.controller.getSnapshot();
    expect(snapshot.report).toBeNull();
    expect(snapshot.error).toBeNull();
    expect(snapshot.loading).toBe(true);

    await h.resolveRead(1, buildReport('2026-12-29', 7));
    snapshot = h.controller.getSnapshot();
    expect(snapshot.report?.today).toBe('2026-12-29');
    expect(snapshot.loading).toBe(false);

    const h2 = createHarness();
    h2.controller.begin(7);
    h2.state.date = '2026-12-29';
    h2.controller.triggerAutoRefresh('2026-12-29');
    await h2.resolveRead(0, buildReport('2026-12-28', 7));
    snapshot = h2.controller.getSnapshot();
    expect(snapshot.report).toBeNull();
    expect(snapshot.loading).toBe(true);
    await h2.resolveRead(1, buildReport('2026-12-29', 7));
    expect(h2.controller.getSnapshot().report?.today).toBe('2026-12-29');
  });

  it('TC-32：自动刷新在途时切换范围，旧自动刷新响应（成功/失败）丢弃，新范围读取写回', async () => {
    const h = createHarness();
    h.controller.begin(7);
    await h.resolveRead(0, buildReport('2026-12-28', 7));
    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    h.controller.selectRange(30);
    expect(h.routineCheckins.mock.calls[2]).toEqual(['2026-12-29', 30]);

    let snapshot = h.controller.getSnapshot();
    expect(snapshot.range).toBe(30);
    expect(snapshot.report).toBeNull();
    expect(snapshot.loading).toBe(true);

    await h.resolveRead(1, buildReport('2026-12-29', 7));
    snapshot = h.controller.getSnapshot();
    expect(snapshot.report).toBeNull();
    expect(snapshot.loading).toBe(true);
    expect(snapshot.error).toBeNull();

    await h.resolveRead(2, buildReport('2026-12-29', 30));
    snapshot = h.controller.getSnapshot();
    expect(snapshot.report?.windowDays).toBe(30);
    expect(snapshot.range).toBe(30);

    const h2 = createHarness();
    h2.controller.begin(7);
    await h2.resolveRead(0, buildReport('2026-12-28', 7));
    h2.state.date = '2026-12-29';
    h2.controller.triggerAutoRefresh('2026-12-29');
    h2.controller.selectRange(30);
    await h2.rejectRead(1, new Error('旧自动刷新失败'));
    snapshot = h2.controller.getSnapshot();
    expect(snapshot.error).toBeNull();
    expect(snapshot.loading).toBe(true);
    await h2.resolveRead(2, buildReport('2026-12-29', 30));
    snapshot = h2.controller.getSnapshot();
    expect(snapshot.error).toBeNull();
    expect(snapshot.report?.windowDays).toBe(30);
  });

  it('TC-33：自动刷新在途时手动重读成为最新，旧自动刷新响应丢弃', async () => {
    const h = createHarness();
    h.controller.begin(7);
    await h.resolveRead(0, buildReport('2026-12-28', 7));
    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    const manual = h.controller.reread();
    expect(h.routineCheckins).toHaveBeenCalledTimes(3);
    expect(h.routineCheckins.mock.calls[2]).toEqual(['2026-12-29', 7]);

    await h.rejectRead(1, new Error('旧自动刷新失败'));
    let snapshot = h.controller.getSnapshot();
    expect(snapshot.error).toBeNull();
    expect(snapshot.report?.today).toBe('2026-12-28');

    const manualReport = buildReport('2026-12-29', 7);
    await h.resolveRead(2, manualReport);
    await manual;
    snapshot = h.controller.getSnapshot();
    expect(snapshot.report).toEqual(manualReport);
    expect(snapshot.error).toBeNull();
  });

  it('TC-36/37：连续跨两日只采纳最新日期读取，旧日期成功/失败均丢弃', async () => {
    const h = createHarness();
    h.controller.begin(30);
    await h.resolveRead(0, buildReport('2026-12-28', 30));
    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    h.state.date = '2026-12-30';
    h.controller.triggerAutoRefresh('2026-12-30');
    expect(h.routineCheckins.mock.calls.slice(1)).toEqual([
      ['2026-12-29', 30],
      ['2026-12-30', 30],
    ]);

    await h.resolveRead(1, buildReport('2026-12-29', 30));
    expect(h.controller.getSnapshot().report?.today).toBe('2026-12-28');
    await h.resolveRead(2, buildReport('2026-12-30', 30));
    expect(h.controller.getSnapshot().report?.today).toBe('2026-12-30');
    expect(h.controller.getSnapshot().range).toBe(30);

    const h2 = createHarness();
    h2.controller.begin(30);
    await h2.resolveRead(0, buildReport('2026-12-28', 30));
    h2.state.date = '2026-12-29';
    h2.controller.triggerAutoRefresh('2026-12-29');
    h2.state.date = '2026-12-30';
    h2.controller.triggerAutoRefresh('2026-12-30');
    await h2.rejectRead(1, new Error('旧日期失败'));
    expect(h2.controller.getSnapshot().error).toBeNull();
    await h2.resolveRead(2, buildReport('2026-12-30', 30));
    expect(h2.controller.getSnapshot().report?.today).toBe('2026-12-30');
  });

  it('TC-35：离开固定项页签后旧响应丢弃并清空状态，切回按现有行为重置为 7 天', async () => {
    const h = createHarness();
    h.controller.begin(7);
    await h.resolveRead(0, buildReport('2026-12-28', 7));
    h.controller.selectRange(30);
    await h.resolveRead(1, buildReport('2026-12-28', 30));
    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');

    h.state.tab = 'stats';
    h.controller.leave();
    let snapshot = h.controller.getSnapshot();
    expect(snapshot).toEqual({ range: 30, report: null, loading: false, error: null });

    await h.resolveRead(2, buildReport('2026-12-29', 30));
    snapshot = h.controller.getSnapshot();
    expect(snapshot.report).toBeNull();
    expect(snapshot.error).toBeNull();

    h.state.tab = 'routines';
    h.controller.begin(7);
    expect(h.routineCheckins).toHaveBeenCalledTimes(4);
    expect(h.routineCheckins.mock.calls[3]).toEqual(['2026-12-29', 7]);
    expect(h.controller.getSnapshot().range).toBe(7);
  });

  it('TC-30/55：自动刷新返回空报告时替换旧报告并进入空态，N 与当前范围一致', async () => {
    const h = createHarness();
    h.controller.begin(30);
    await h.resolveRead(0, buildReport('2026-12-28', 30));
    h.state.date = '2026-12-29';
    h.controller.triggerAutoRefresh('2026-12-29');
    await h.resolveRead(1, buildReport('2026-12-29', 30, true));

    const snapshot = h.controller.getSnapshot();
    expect(snapshot.report?.summaries).toEqual([]);
    expect(snapshot.report?.details).toEqual([]);
    expect(snapshot.loading).toBe(false);
    expect(snapshot.error).toBeNull();

    const html = h.panelHtml();
    expect(html).toContain('近 30 天没有固定项打卡记录');
    expect(html).not.toContain('喝水');
    expect(html).not.toContain('today-skeleton');
  });

  it('TC-48：非固定项页签或页面不可见时触发条件不成立，不发读取', () => {
    const h = createHarness({ tab: 'stats' });
    h.controller.triggerAutoRefresh('2026-12-28');
    expect(h.routineCheckins).not.toHaveBeenCalled();

    h.state.tab = 'routines';
    h.state.visible = false;
    h.controller.triggerAutoRefresh('2026-12-28');
    expect(h.routineCheckins).not.toHaveBeenCalled();
  });

  it('TC-44：自动刷新只调用只读 routineCheckins，不触碰写接口与浏览器持久化，面板无写操作入口', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: vi.fn(), setItem, removeItem: vi.fn() });
    vi.stubGlobal('sessionStorage', { getItem: vi.fn(), setItem, removeItem: vi.fn() });
    try {
      const h = createHarness();
      h.controller.begin(30);
      await h.resolveRead(0, buildReport('2026-12-28', 30));
      h.state.date = '2026-12-29';
      h.controller.triggerAutoRefresh('2026-12-29');
      await h.resolveRead(1, buildReport('2026-12-29', 30));

      expect(h.routineCheckins).toHaveBeenCalledTimes(2);
      expect(h.writes.weeklyCompletion).not.toHaveBeenCalled();
      expect(h.writes.revertEntry).not.toHaveBeenCalled();
      expect(setItem).not.toHaveBeenCalled();

      expect(h.controller.getSnapshot().range).toBe(30);
      expect(h.state.tab).toBe('routines');
      const html = h.panelHtml();
      expect(html).not.toMatch(/<button|<input|<form/);
      expect(html).not.toContain('撤销');
      expect(html).not.toContain('删除');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('本地日期观察器与读取编排联动（假时钟 + 假可见性）', () => {
  it('TC-20/37/43：可见跨午夜 60 秒内自动发起读取，连续跨日各一次，同日定时/焦点不重复', async () => {
    const w = createWiredHarness();
    const watcher = w.startWatcher();
    w.controller.begin(30);
    await w.resolveRead(0, buildReport('2026-12-28', 30));

    w.advance(31_000);
    expect(w.routineCheckins).toHaveBeenCalledTimes(2);
    expect(w.routineCheckins.mock.calls[1]).toEqual(['2026-12-29', 30]);
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-28');
    expect(w.controller.getSnapshot().loading).toBe(false);

    await w.resolveRead(1, buildReport('2026-12-29', 30));
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-29');

    w.advance(120_000);
    w.dispatchFocus();
    expect(w.routineCheckins).toHaveBeenCalledTimes(2);

    w.advanceTo(new Date(2026, 11, 30, 0, 0, 5, 0));
    expect(w.routineCheckins).toHaveBeenCalledTimes(3);
    expect(w.routineCheckins.mock.calls[2]).toEqual(['2026-12-30', 30]);
    await w.resolveRead(2, buildReport('2026-12-30', 30));
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-30');
    expect(w.controller.getSnapshot().range).toBe(30);
    expect(w.state.tab).toBe('routines');
    watcher.stop();
  });

  it('TC-38 至 TC-41：隐藏期间跨多日不刷新，恢复可见立即按最新日期补一次，同日已刷新后不重复', async () => {
    const w = createWiredHarness();
    const watcher = w.startWatcher();
    w.controller.begin(30);
    await w.resolveRead(0, buildReport('2026-12-28', 30));

    w.setVisible(false);
    expect(w.scheduledCount()).toBe(0);

    w.advanceTo(new Date(2026, 11, 31, 0, 0, 5, 0));
    expect(w.routineCheckins).toHaveBeenCalledTimes(1);
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-28');

    w.setVisible(true);
    expect(w.routineCheckins).toHaveBeenCalledTimes(2);
    expect(w.routineCheckins.mock.calls[1]).toEqual(['2026-12-31', 30]);
    await w.resolveRead(1, buildReport('2026-12-31', 30));
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-31');

    w.setVisible(false);
    w.setVisible(true);
    expect(w.routineCheckins).toHaveBeenCalledTimes(2);
    watcher.stop();
  });

  it('TC-42：日期回退按回退后的日期发起读取，在途保留旧报告，成功后按新基准日显示', async () => {
    const w = createWiredHarness({ start: new Date(2026, 11, 29, 12, 0, 0, 0) });
    const watcher = w.startWatcher();
    w.controller.begin(30);
    await w.resolveRead(0, buildReport('2026-12-29', 30));

    w.setNow(new Date(2026, 11, 28, 12, 0, 0, 0));
    w.dispatchFocus();
    expect(w.routineCheckins).toHaveBeenCalledTimes(2);
    expect(w.routineCheckins.mock.calls[1]).toEqual(['2026-12-28', 30]);
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-29');
    expect(w.controller.getSnapshot().loading).toBe(false);

    await w.resolveRead(1, buildReport('2026-12-28', 30));
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-28');
    expect(w.controller.getSnapshot().range).toBe(30);
    watcher.stop();
  });

  it('TC-24/25：同一日期自动刷新失败后不自动重试，下一次隐藏→可见才重新评估', async () => {
    const w = createWiredHarness();
    const watcher = w.startWatcher();
    w.controller.begin(30);
    await w.resolveRead(0, buildReport('2026-12-28', 30));

    w.advance(31_000);
    expect(w.routineCheckins).toHaveBeenCalledTimes(2);
    await w.rejectRead(1, new Error('服务器错误'));
    expect(w.controller.getSnapshot().error).toBe('服务器错误');
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-28');

    w.advance(120_000);
    w.dispatchFocus();
    expect(w.routineCheckins).toHaveBeenCalledTimes(2);

    w.setVisible(false);
    w.setVisible(true);
    expect(w.routineCheckins).toHaveBeenCalledTimes(3);
    expect(w.routineCheckins.mock.calls[2]).toEqual(['2026-12-29', 30]);
    await w.resolveRead(2, buildReport('2026-12-29', 30));
    expect(w.controller.getSnapshot().error).toBeNull();
    expect(w.controller.getSnapshot().report?.today).toBe('2026-12-29');
    watcher.stop();
  });
});
