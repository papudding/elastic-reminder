/**
 * 本地日期观察器：不依赖 React，时钟、定时器与可见性都可注入，便于用假时钟单测。
 * 页面可见时在下一个本地午夜 + 1 秒内唤醒，同时以不超过 30 秒的轮询兜底；
 * 隐藏时暂停定时器，恢复可见时只回调 onVisible 一次，不额外触发 onDateChange。
 */

export const LOCAL_DATE_CHECK_POLL_MS = 30_000;
export const MIDNIGHT_CHECK_SLACK_MS = 1_000;

export interface LocalDateWatcherDeps {
  now: () => Date;
  localDateOf: (date: Date) => string;
  isVisible: () => boolean;
  setTimer: (callback: () => void, delayMs: number) => number;
  clearTimer: (id: number) => void;
  onVisibilityChange: (listener: () => void) => () => void;
  onFocus: (listener: () => void) => () => void;
}

export interface LocalDateWatcherHandlers {
  onDateChange: (nextDate: string) => void;
  onVisible: (currentDate: string) => void;
}

export interface LocalDateWatcher {
  start(): void;
  stop(): void;
}

/** 距下一次检查的延迟：下一个本地 00:00 + slack，最坏不超过 pollMs，最小 1ms。 */
export function nextLocalDateCheckDelay(
  now: Date,
  pollMs: number = LOCAL_DATE_CHECK_POLL_MS,
  slackMs: number = MIDNIGHT_CHECK_SLACK_MS,
): number {
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(1, Math.min(pollMs, nextMidnight.getTime() - now.getTime() + slackMs));
}

export function createLocalDateWatcher(
  deps: LocalDateWatcherDeps,
  handlers: LocalDateWatcherHandlers,
): LocalDateWatcher {
  let started = false;
  let timerId: number | null = null;
  let observedDate: string | null = null;
  let lastKnownVisible = false;
  let unsubscribeVisibility: (() => void) | null = null;
  let unsubscribeFocus: (() => void) | null = null;

  const clearScheduled = (): void => {
    if (timerId === null) {
      return;
    }
    const id = timerId;
    timerId = null;
    deps.clearTimer(id);
  };

  const scheduleNext = (): void => {
    if (!started || !deps.isVisible() || timerId !== null) {
      return;
    }
    timerId = deps.setTimer(handleTimer, nextLocalDateCheckDelay(deps.now()));
  };

  function handleTimer(): void {
    timerId = null;
    if (!started) {
      return;
    }
    runDateCheck();
    if (started && deps.isVisible() && timerId === null) {
      scheduleNext();
    }
  }

  function runDateCheck(): void {
    if (!started || !deps.isVisible()) {
      return;
    }
    const date = deps.localDateOf(deps.now());
    if (date === observedDate) {
      return;
    }
    observedDate = date;
    try {
      handlers.onDateChange(date);
    } catch {
      // 回调异常不能破坏观察器状态；后续日期检查仍需继续。
    }
  }

  function handleFocus(): void {
    if (!started || !deps.isVisible()) {
      return;
    }
    runDateCheck();
  }

  function handleVisibility(): void {
    if (!started) {
      return;
    }
    const nowVisible = deps.isVisible();
    const wasVisible = lastKnownVisible;
    lastKnownVisible = nowVisible;
    if (wasVisible === nowVisible) {
      return;
    }
    if (!nowVisible) {
      clearScheduled();
      return;
    }
    clearScheduled();
    const date = deps.localDateOf(deps.now());
    observedDate = date;
    try {
      handlers.onVisible(date);
    } catch {
      // 回调异常不改变观察器状态；恢复可见后仍需继续排程。
    }
    if (started && deps.isVisible() && timerId === null) {
      scheduleNext();
    }
  }

  const start = (): void => {
    if (started) {
      return;
    }
    started = true;
    observedDate = deps.localDateOf(deps.now());
    lastKnownVisible = deps.isVisible();
    unsubscribeVisibility = deps.onVisibilityChange(handleVisibility);
    unsubscribeFocus = deps.onFocus(handleFocus);
    if (lastKnownVisible) {
      scheduleNext();
    }
  };

  const stop = (): void => {
    if (!started) {
      return;
    }
    started = false;
    clearScheduled();
    const removeVisibility = unsubscribeVisibility;
    unsubscribeVisibility = null;
    if (removeVisibility !== null) {
      removeVisibility();
    }
    const removeFocus = unsubscribeFocus;
    unsubscribeFocus = null;
    if (removeFocus !== null) {
      removeFocus();
    }
  };

  return { start, stop };
}
