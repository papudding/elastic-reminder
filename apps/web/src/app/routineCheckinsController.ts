import type { RoutineCheckinReport, RoutineCheckinWindowDays } from '@elastic-reminder/domain';
import {
  shouldTriggerRoutineAutoRefresh,
  shouldWriteBackRoutineRead,
  type StatsTab,
} from './routineAutoRefresh';

/**
 * 统计复盘页「固定项打卡」读取编排：不依赖 React/DOM，时钟、可见性、页签与错误转换均可注入。
 * 页面用 useSyncExternalStore 订阅快照；自动刷新、范围切换、写后重读与离开页签共用同一套
 * 「发起时捕获日期/范围/页签 + 单调序号 + 四步写回守卫」状态机。
 */

export interface RoutineCheckinsSnapshot {
  range: RoutineCheckinWindowDays;
  report: RoutineCheckinReport | null;
  loading: boolean;
  error: string | null;
}

export interface RoutineCheckinsDeps {
  readReport: (
    today: string,
    windowDays: RoutineCheckinWindowDays,
  ) => Promise<RoutineCheckinReport>;
  localDate: () => string;
  formatError: (reason: unknown) => string;
  isVisible: () => boolean;
  currentTab: () => StatsTab;
}

export interface RoutineCheckinsController {
  subscribe(listener: () => void): () => void;
  getSnapshot(): RoutineCheckinsSnapshot;
  /** 进入固定项页签或切换范围：清空当前报告与错误条并显示加载占位。 */
  begin(nextRange: RoutineCheckinWindowDays): void;
  /** 用户切换 7/30 天范围：只在固定项页签且范围确有变化时重读。 */
  selectRange(nextRange: RoutineCheckinWindowDays): void;
  /** 手动刷新、写后重读、对话后补读：保留已展示内容与错误条，仅全新首读时置加载。 */
  reread(): Promise<void>;
  /** 本地日期变化或恢复可见：按触发条件直读，不重置范围、不清空已有报告/错误条。 */
  triggerAutoRefresh(currentDate: string): void;
  /** 离开固定项页签：自增序号并清空固定项状态，在途读取响应全部作废。 */
  leave(): void;
}

interface RoutineReadDescriptor {
  seq: number;
  requestedDate: string;
  requestedRange: RoutineCheckinWindowDays;
  startedOnRoutinesTab: boolean;
}

export function createRoutineCheckinsController(
  deps: RoutineCheckinsDeps,
): RoutineCheckinsController {
  let range: RoutineCheckinWindowDays = 7;
  let report: RoutineCheckinReport | null = null;
  let loading = false;
  let error: string | null = null;
  // 固定项读取的单调序号：进入/离开页签、切换范围、重读、自动刷新都自增，旧响应据此整次丢弃。
  let seq = 0;
  let snapshot: RoutineCheckinsSnapshot = { range, report, loading, error };
  const listeners = new Set<() => void>();

  const publish = (): void => {
    snapshot = { range, report, loading, error };
    listeners.forEach((listener) => listener());
  };

  const writeBackAllowed = (read: RoutineReadDescriptor): boolean =>
    shouldWriteBackRoutineRead({
      seq: read.seq,
      latestSeq: seq,
      readDate: read.requestedDate,
      currentDate: deps.localDate(),
      readRange: read.requestedRange,
      currentRange: range,
      startedOnRoutinesTab: read.startedOnRoutinesTab,
      currentTab: deps.currentTab(),
    });

  const readRoutines = async (read: RoutineReadDescriptor): Promise<void> => {
    const { seq: readSeq, requestedDate, requestedRange, startedOnRoutinesTab } = read;
    const descriptor: RoutineReadDescriptor = {
      seq: readSeq,
      requestedDate,
      requestedRange,
      startedOnRoutinesTab,
    };
    try {
      const nextReport = await deps.readReport(requestedDate, requestedRange);
      if (!writeBackAllowed(descriptor)) {
        return;
      }
      report = nextReport;
      loading = false;
      error = null;
      publish();
    } catch (reason: unknown) {
      if (!writeBackAllowed(descriptor)) {
        return;
      }
      loading = false;
      error = deps.formatError(reason);
      publish();
    }
  };

  const startRead = (
    requestedRange: RoutineCheckinWindowDays,
    requestedDate: string = deps.localDate(),
  ): Promise<void> => {
    seq += 1;
    return readRoutines({
      seq,
      requestedDate,
      requestedRange,
      startedOnRoutinesTab: deps.currentTab() === 'routines',
    });
  };

  const begin = (nextRange: RoutineCheckinWindowDays): void => {
    range = nextRange;
    report = null;
    error = null;
    loading = true;
    publish();
    void startRead(nextRange);
  };

  const selectRange = (nextRange: RoutineCheckinWindowDays): void => {
    if (deps.currentTab() !== 'routines' || range === nextRange) {
      return;
    }
    begin(nextRange);
  };

  const reread = (): Promise<void> => {
    const requestedRange = range;
    // 写后重读/刷新保留已展示内容与错误条；只有既无内容也无错误时才显示加载占位。
    if (report === null && error === null) {
      loading = true;
      publish();
    }
    return startRead(requestedRange);
  };

  const triggerAutoRefresh = (currentDate: string): void => {
    if (
      !shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: report?.today ?? null,
        tab: deps.currentTab(),
        visible: deps.isVisible(),
      })
    ) {
      return;
    }
    // 已有报告或错误条时保留现状，不显示加载占位；仅在全新首读时置加载。
    if (report === null && error === null) {
      loading = true;
      publish();
    }
    // 自动刷新直接发起新读取并同步自增序号：不经过会跳过的 runRead / runLatestRead。
    void startRead(range, currentDate);
  };

  const leave = (): void => {
    seq += 1;
    report = null;
    error = null;
    loading = false;
    publish();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    subscribe,
    getSnapshot: () => snapshot,
    begin,
    selectRange,
    reread,
    triggerAutoRefresh,
    leave,
  };
}
