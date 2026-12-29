import { describe, expect, it } from 'vitest';
import { localDate } from '../src/app/format';
import {
  createLocalDateWatcher,
  LOCAL_DATE_CHECK_POLL_MS,
  MIDNIGHT_CHECK_SLACK_MS,
  nextLocalDateCheckDelay,
  type LocalDateWatcher,
  type LocalDateWatcherDeps,
  type LocalDateWatcherHandlers,
} from '../src/app/localDateWatcher';

interface ScheduledTimer {
  id: number;
  at: number;
  delayMs: number;
  callback: () => void;
}

function createHarness(start: Date, initialVisible = true) {
  let nowMs = start.getTime();
  let visible = initialVisible;
  let nextTimerId = 1;
  const timers = new Map<number, ScheduledTimer>();
  const visibilityListeners = new Set<() => void>();
  const focusListeners = new Set<() => void>();
  const dateChanges: string[] = [];
  const dateChangeTimes: number[] = [];
  const visibleCalls: string[] = [];
  const visibleCallTimes: number[] = [];
  const delays: number[] = [];

  const deps: LocalDateWatcherDeps = {
    now: () => new Date(nowMs),
    localDateOf: localDate,
    isVisible: () => visible,
    setTimer: (callback, delayMs) => {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, { id, at: nowMs + delayMs, delayMs, callback });
      delays.push(delayMs);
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

  const sortedTimers = (upTo?: number): ScheduledTimer[] =>
    [...timers.values()]
      .filter((timer) => upTo === undefined || timer.at <= upTo)
      .sort((left, right) => left.at - right.at || left.id - right.id);

  const fireNextTimer = (): void => {
    const timer = sortedTimers()[0];
    if (timer === undefined) {
      throw new Error('没有待触发的定时器');
    }
    timers.delete(timer.id);
    timer.callback();
  };

  const advance = (ms: number): void => {
    const target = nowMs + ms;
    for (;;) {
      const timer = sortedTimers(target)[0];
      if (timer === undefined) {
        break;
      }
      timers.delete(timer.id);
      nowMs = Math.max(nowMs, timer.at);
      timer.callback();
    }
    nowMs = target;
  };

  const createWatcher = (overrides?: Partial<LocalDateWatcherHandlers>): LocalDateWatcher =>
    createLocalDateWatcher(deps, {
      onDateChange: (nextDate) => {
        dateChanges.push(nextDate);
        dateChangeTimes.push(nowMs);
        overrides?.onDateChange?.(nextDate);
      },
      onVisible: (currentDate) => {
        visibleCalls.push(currentDate);
        visibleCallTimes.push(nowMs);
        overrides?.onVisible?.(currentDate);
      },
    });

  return {
    createWatcher,
    dateChanges,
    dateChangeTimes,
    visibleCalls,
    visibleCallTimes,
    delays,
    setNow: (date: Date) => {
      nowMs = date.getTime();
    },
    setVisible: (next: boolean) => {
      visible = next;
    },
    dispatchVisibility: () => {
      [...visibilityListeners].forEach((listener) => listener());
    },
    dispatchFocus: () => {
      [...focusListeners].forEach((listener) => listener());
    },
    fireNextTimer,
    advance,
    scheduledCount: () => timers.size,
    visibilityListenerCount: () => visibilityListeners.size,
    focusListenerCount: () => focusListeners.size,
  };
}

describe('nextLocalDateCheckDelay（TC-01 至 TC-03）', () => {
  it('距午夜超过 30 秒时钳到 30 秒，支持自定义轮询间隔', () => {
    const noon = new Date(2026, 11, 28, 12, 0, 0, 0);
    expect(LOCAL_DATE_CHECK_POLL_MS).toBe(30_000);
    expect(MIDNIGHT_CHECK_SLACK_MS).toBe(1_000);
    expect(nextLocalDateCheckDelay(noon)).toBe(30_000);
    expect(nextLocalDateCheckDelay(noon, 1_000)).toBe(1_000);
  });

  it('临近午夜返回距下一个本地 00:00 + 1 秒，结果恒在 [1, pollMs]', () => {
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 28, 23, 59, 59, 0))).toBe(2_000);
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 28, 23, 59, 59, 900))).toBe(1_100);
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 28, 23, 59, 59, 999))).toBe(1_001);
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 29, 0, 0, 0, 0))).toBe(30_000);
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 28, 23, 59, 59, 999), 1)).toBe(1);
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 28, 23, 59, 59, 0), 30_000, 0)).toBe(1_000);
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 28, 23, 59, 59, 999), 1_000, 0)).toBe(1);
  });

  it('跨月、跨年、闰年与非闰年均按本地日历计算', () => {
    expect(nextLocalDateCheckDelay(new Date(2026, 11, 31, 23, 59, 59, 0))).toBe(2_000);
    expect(nextLocalDateCheckDelay(new Date(2027, 11, 31, 23, 59, 59, 0))).toBe(2_000);
    expect(nextLocalDateCheckDelay(new Date(2028, 1, 28, 23, 59, 59, 0))).toBe(2_000);
    expect(nextLocalDateCheckDelay(new Date(2027, 1, 28, 23, 59, 59, 0))).toBe(2_000);
    expect(nextLocalDateCheckDelay(new Date(2028, 1, 29, 12, 0, 0, 0))).toBe(30_000);
  });
});

describe('createLocalDateWatcher（TC-04 至 TC-11）', () => {
  it('TC-04：start 记录当前观察日并只订阅/排程一次，不触发 onVisible', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const watcher = harness.createWatcher();
    watcher.start();
    watcher.start();
    expect(harness.dateChanges).toEqual([]);
    expect(harness.visibleCalls).toEqual([]);
    expect(harness.visibilityListenerCount()).toBe(1);
    expect(harness.focusListenerCount()).toBe(1);
    expect(harness.scheduledCount()).toBe(1);
  });

  it('TC-05：可见时日期变化只回调一次，同一日期重复定时与焦点唤醒不重复回调', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const watcher = harness.createWatcher();
    watcher.start();

    harness.setNow(new Date(2026, 11, 29, 0, 0, 0));
    harness.fireNextTimer();
    expect(harness.dateChanges).toEqual(['2026-12-29']);
    expect(harness.scheduledCount()).toBe(1);

    harness.dispatchFocus();
    harness.fireNextTimer();
    harness.dispatchFocus();
    expect(harness.dateChanges).toEqual(['2026-12-29']);
    expect(harness.scheduledCount()).toBe(1);
  });

  it('TC-06：连续跨过多个午夜时每个新日期各回调一次', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const watcher = harness.createWatcher();
    watcher.start();

    harness.setNow(new Date(2026, 11, 29, 0, 0, 1));
    harness.fireNextTimer();
    harness.setNow(new Date(2026, 11, 30, 0, 0, 1));
    harness.fireNextTimer();

    expect(harness.dateChanges).toEqual(['2026-12-29', '2026-12-30']);
  });

  it('TC-07：本地日期回退与前进都按日期字符串不等触发一次', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const watcher = harness.createWatcher();
    watcher.start();

    harness.setNow(new Date(2026, 11, 27, 12, 0, 0));
    harness.fireNextTimer();
    harness.setNow(new Date(2026, 11, 29, 12, 0, 0));
    harness.dispatchFocus();

    expect(harness.dateChanges).toEqual(['2026-12-27', '2026-12-29']);
  });

  it('TC-08：隐藏时清除定时器且不回调；恢复可见只回调一次 onVisible 并重新排程', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const watcher = harness.createWatcher();
    watcher.start();

    harness.setVisible(false);
    harness.dispatchVisibility();
    expect(harness.scheduledCount()).toBe(0);

    harness.setNow(new Date(2026, 11, 29, 0, 5, 0));
    harness.dispatchFocus();
    expect(harness.dateChanges).toEqual([]);

    harness.setVisible(true);
    harness.dispatchVisibility();
    expect(harness.visibleCalls).toEqual(['2026-12-29']);
    expect(harness.dateChanges).toEqual([]);
    expect(harness.scheduledCount()).toBe(1);

    harness.fireNextTimer();
    expect(harness.dateChanges).toEqual([]);
  });

  it('TC-09：可见性同态、同日焦点、跨日焦点与隐藏焦点分支正确', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const watcher = harness.createWatcher();
    watcher.start();

    harness.dispatchVisibility();
    harness.dispatchFocus();
    expect(harness.dateChanges).toEqual([]);
    expect(harness.visibleCalls).toEqual([]);

    harness.setVisible(false);
    harness.dispatchVisibility();
    harness.dispatchVisibility();
    harness.dispatchFocus();
    expect(harness.dateChanges).toEqual([]);
    expect(harness.visibleCalls).toEqual([]);

    harness.setNow(new Date(2026, 11, 29, 0, 1, 0));
    harness.setVisible(true);
    harness.dispatchVisibility();
    expect(harness.visibleCalls).toEqual(['2026-12-29']);
    expect(harness.dateChanges).toEqual([]);

    harness.setNow(new Date(2026, 11, 30, 0, 1, 0));
    harness.dispatchFocus();
    expect(harness.dateChanges).toEqual(['2026-12-30']);
    expect(harness.visibleCalls).toEqual(['2026-12-29']);

    harness.setVisible(false);
    harness.dispatchVisibility();
    harness.setNow(new Date(2026, 11, 31, 0, 1, 0));
    harness.dispatchFocus();
    expect(harness.dateChanges).toEqual(['2026-12-30']);

    harness.setVisible(true);
    harness.dispatchVisibility();
    expect(harness.visibleCalls).toEqual(['2026-12-29', '2026-12-31']);
    harness.setVisible(false);
    harness.dispatchVisibility();
    harness.setVisible(true);
    harness.dispatchVisibility();
    expect(harness.visibleCalls).toEqual(['2026-12-29', '2026-12-31', '2026-12-31']);
  });

  it('从隐藏状态启动时不排程也不回调，首次变为可见才触发 onVisible', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0), false);
    const watcher = harness.createWatcher();
    watcher.start();
    expect(harness.scheduledCount()).toBe(0);
    expect(harness.visibleCalls).toEqual([]);

    harness.setVisible(true);
    harness.dispatchVisibility();
    expect(harness.visibleCalls).toEqual(['2026-12-28']);
    expect(harness.dateChanges).toEqual([]);
    expect(harness.scheduledCount()).toBe(1);
  });

  it('TC-10：stop 清理定时器与监听，可重复调用；回调内 stop 不再排程；回调抛错不破坏状态', () => {
    const harness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const watcher = harness.createWatcher();
    watcher.start();
    watcher.stop();
    watcher.stop();
    expect(harness.scheduledCount()).toBe(0);
    expect(harness.visibilityListenerCount()).toBe(0);
    expect(harness.focusListenerCount()).toBe(0);
    harness.dispatchVisibility();
    harness.dispatchFocus();
    expect(harness.dateChanges).toEqual([]);
    expect(harness.visibleCalls).toEqual([]);

    const stopHarness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    let stoppingWatcher: LocalDateWatcher | null = null;
    stoppingWatcher = stopHarness.createWatcher({
      onDateChange: () => {
        stoppingWatcher?.stop();
      },
    });
    stoppingWatcher.start();
    stopHarness.setNow(new Date(2026, 11, 29, 0, 0, 1));
    stopHarness.fireNextTimer();
    expect(stopHarness.dateChanges).toEqual(['2026-12-29']);
    expect(stopHarness.scheduledCount()).toBe(0);
    expect(stopHarness.visibilityListenerCount()).toBe(0);
    expect(stopHarness.focusListenerCount()).toBe(0);

    const throwingHarness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const throwingWatcher = throwingHarness.createWatcher({
      onDateChange: () => {
        throw new Error('回调失败');
      },
    });
    throwingWatcher.start();
    throwingHarness.setNow(new Date(2026, 11, 29, 0, 0, 1));
    expect(() => throwingHarness.fireNextTimer()).not.toThrow();
    expect(throwingHarness.scheduledCount()).toBe(1);
    throwingHarness.setNow(new Date(2026, 11, 30, 0, 0, 1));
    expect(() => throwingHarness.fireNextTimer()).not.toThrow();
    expect(throwingHarness.dateChanges).toEqual(['2026-12-29', '2026-12-30']);
  });

  it('TC-11：可见跨午夜在 30 秒轮询窗口内发现；恢复可见同步回调', () => {
    const midnight = new Date(2026, 11, 29, 0, 0, 0, 0).getTime();
    const visibleHarness = createHarness(new Date(2026, 11, 28, 23, 59, 0, 0));
    const visibleWatcher = visibleHarness.createWatcher();
    visibleWatcher.start();
    visibleHarness.advance(60_000);
    expect(visibleHarness.dateChanges).toEqual(['2026-12-29']);
    expect((visibleHarness.dateChangeTimes[0] ?? 0) - midnight).toBeLessThanOrEqual(60_000);

    const hiddenHarness = createHarness(new Date(2026, 11, 28, 12, 0, 0));
    const hiddenWatcher = hiddenHarness.createWatcher();
    hiddenWatcher.start();
    hiddenHarness.setVisible(false);
    hiddenHarness.dispatchVisibility();
    hiddenHarness.setNow(new Date(2026, 11, 29, 0, 30, 0));
    hiddenHarness.setVisible(true);
    const restoreAt = new Date(2026, 11, 29, 0, 30, 0).getTime();
    hiddenHarness.dispatchVisibility();
    expect(hiddenHarness.visibleCalls).toEqual(['2026-12-29']);
    expect((hiddenHarness.visibleCallTimes[0] ?? 0) - restoreAt).toBeLessThanOrEqual(1_000);
  });
});
