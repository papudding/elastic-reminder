import type { RoutineCheckinWindowDays } from '@elastic-reminder/domain';

export type StatsTab = 'stats' | 'today' | 'routines';

export interface RoutineAutoTriggerInput {
  /** 当前本地日期 YYYY-MM-DD。 */
  currentDate: string;
  /** 当前已展示报告的基准日；尚未有报告时为 null。 */
  reportToday: string | null;
  /** 当前统计复盘内层页签。 */
  tab: StatsTab;
  /** 页面当前是否可见（document.visibilityState === 'visible'）。 */
  visible: boolean;
}

/** 仅在“无报告或报告基准日不是当前日期 -> 固定项页签 -> 页面可见”三步全成立时自动刷新。 */
export function shouldTriggerRoutineAutoRefresh(input: RoutineAutoTriggerInput): boolean {
  if (!(input.reportToday === null || input.reportToday !== input.currentDate)) {
    return false;
  }
  if (input.tab !== 'routines') {
    return false;
  }
  if (input.visible !== true) {
    return false;
  }
  return true;
}

export interface RoutineWritebackInput {
  /** 本次读取发起时分配的序号。 */
  seq: number;
  /** 当前最新读取序号。 */
  latestSeq: number;
  /** 本次读取发起时捕获的日期。 */
  readDate: string;
  /** 响应到达时的本地日期。 */
  currentDate: string;
  /** 本次读取发起时捕获的范围。 */
  readRange: RoutineCheckinWindowDays;
  /** 当前所选范围。 */
  currentRange: RoutineCheckinWindowDays;
  /** 读取发起时是否在固定项打卡页签。 */
  startedOnRoutinesTab: boolean;
  /** 响应到达时的内层页签。 */
  currentTab: StatsTab;
}

/**
 * 四步写回守卫：仍为最新一次读取 -> 读取日期等于当前本地日期 -> 读取范围等于当前所选范围
 * -> 发起时在固定项页签且现在仍在固定项页签。任一步不成立，成功与失败响应都整次丢弃。
 */
export function shouldWriteBackRoutineRead(input: RoutineWritebackInput): boolean {
  if (input.seq !== input.latestSeq) {
    return false;
  }
  if (input.readDate !== input.currentDate) {
    return false;
  }
  if (input.readRange !== input.currentRange) {
    return false;
  }
  if (!(input.startedOnRoutinesTab === true && input.currentTab === 'routines')) {
    return false;
  }
  return true;
}
