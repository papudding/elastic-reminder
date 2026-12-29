import { describe, expect, it } from 'vitest';
import {
  shouldTriggerRoutineAutoRefresh,
  shouldWriteBackRoutineRead,
  type RoutineAutoTriggerInput,
  type RoutineWritebackInput,
  type StatsTab,
} from '../src/app/routineAutoRefresh';

const TABS: StatsTab[] = ['stats', 'today', 'routines'];

function baseWriteback(overrides: Partial<RoutineWritebackInput> = {}): RoutineWritebackInput {
  return {
    seq: 1,
    latestSeq: 1,
    readDate: '2026-12-28',
    currentDate: '2026-12-28',
    readRange: 7,
    currentRange: 7,
    startedOnRoutinesTab: true,
    currentTab: 'routines',
    ...overrides,
  };
}

describe('shouldTriggerRoutineAutoRefresh（TC-12、TC-13）', () => {
  it('完整真值表：无报告或基准日不同 + routines + 页面可见才触发', () => {
    const currentDate = '2026-12-29';
    const reportTodays = [null, '2026-12-29', '2026-12-28', '2026-12-30'] as const;
    for (const reportToday of reportTodays) {
      for (const tab of TABS) {
        for (const visible of [true, false]) {
          const input: RoutineAutoTriggerInput = { currentDate, reportToday, tab, visible };
          const snapshot = { ...input };
          const expected =
            (reportToday === null || reportToday !== currentDate) && tab === 'routines' && visible;
          expect(shouldTriggerRoutineAutoRefresh(input)).toBe(expected);
          expect(input).toEqual(snapshot);
        }
      }
    }
  });

  it('重点边界：基准日相等不重复刷新、无报告触发、非 routines/不可见不触发、未来与回退日期触发', () => {
    const currentDate = '2026-12-29';
    expect(
      shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: '2026-12-29',
        tab: 'routines',
        visible: true,
      }),
    ).toBe(false);
    expect(
      shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: null,
        tab: 'routines',
        visible: true,
      }),
    ).toBe(true);
    expect(
      shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: null,
        tab: 'stats',
        visible: true,
      }),
    ).toBe(false);
    expect(
      shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: null,
        tab: 'today',
        visible: true,
      }),
    ).toBe(false);
    expect(
      shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: null,
        tab: 'routines',
        visible: false,
      }),
    ).toBe(false);
    expect(
      shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: '2026-12-28',
        tab: 'routines',
        visible: true,
      }),
    ).toBe(true);
    expect(
      shouldTriggerRoutineAutoRefresh({
        currentDate,
        reportToday: '2026-12-30',
        tab: 'routines',
        visible: true,
      }),
    ).toBe(true);
  });
});

describe('shouldWriteBackRoutineRead（TC-14 至 TC-19）', () => {
  it('TC-14：四步全部匹配时写回，7/30 两种范围都成立', () => {
    const input7 = baseWriteback();
    const snapshot = { ...input7 };
    expect(shouldWriteBackRoutineRead(input7)).toBe(true);
    expect(input7).toEqual(snapshot);
    expect(shouldWriteBackRoutineRead(baseWriteback({ readRange: 30, currentRange: 30 }))).toBe(true);
  });

  it('TC-15：序号不是最新时返回 false，即使日期、范围与页签全部匹配', () => {
    expect(shouldWriteBackRoutineRead(baseWriteback({ seq: 1, latestSeq: 2 }))).toBe(false);
  });

  it('TC-16：读取日期与当前本地日期不同返回 false（跨午夜/回退旧读取不写回）', () => {
    expect(
      shouldWriteBackRoutineRead(
        baseWriteback({ readDate: '2026-12-28', currentDate: '2026-12-29' }),
      ),
    ).toBe(false);
    expect(
      shouldWriteBackRoutineRead(
        baseWriteback({ readDate: '2026-12-29', currentDate: '2026-12-28' }),
      ),
    ).toBe(false);
  });

  it('TC-17：读取范围与当前所选范围不同返回 false', () => {
    expect(
      shouldWriteBackRoutineRead(baseWriteback({ readRange: 7, currentRange: 30 })),
    ).toBe(false);
    expect(
      shouldWriteBackRoutineRead(baseWriteback({ readRange: 30, currentRange: 7 })),
    ).toBe(false);
  });

  it('TC-18：发起时不在固定项页签或当前已离开固定项页签均返回 false', () => {
    expect(
      shouldWriteBackRoutineRead(baseWriteback({ startedOnRoutinesTab: false })),
    ).toBe(false);
    expect(shouldWriteBackRoutineRead(baseWriteback({ currentTab: 'stats' }))).toBe(false);
    expect(shouldWriteBackRoutineRead(baseWriteback({ currentTab: 'today' }))).toBe(false);
    expect(
      shouldWriteBackRoutineRead(
        baseWriteback({ startedOnRoutinesTab: false, currentTab: 'stats' }),
      ),
    ).toBe(false);
  });

  it('TC-19：多字段同时不匹配时返回 false，且不修改入参、不抛异常', () => {
    const cases: RoutineWritebackInput[] = [
      baseWriteback({
        seq: 1,
        latestSeq: 2,
        readDate: '2026-12-27',
        currentDate: '2026-12-29',
      }),
      baseWriteback({
        readDate: '2026-12-28',
        currentDate: '2026-12-29',
        readRange: 7,
        currentRange: 30,
      }),
      baseWriteback({
        readRange: 7,
        currentRange: 30,
        startedOnRoutinesTab: true,
        currentTab: 'stats',
      }),
    ];
    for (const input of cases) {
      const snapshot = { ...input };
      expect(shouldWriteBackRoutineRead(input)).toBe(false);
      expect(input).toEqual(snapshot);
    }
  });
});

describe('并发乱序场景的写回守卫序列（TC-29、TC-31 至 TC-36 的纯守卫模拟）', () => {
  interface IssuedRead {
    seq: number;
    readDate: string;
    readRange: 7 | 30;
    startedOnRoutinesTab: boolean;
  }

  function createPageModel(initial: { date: string; range: 7 | 30 }) {
    const state: { date: string; range: 7 | 30; tab: StatsTab } = {
      date: initial.date,
      range: initial.range,
      tab: 'routines',
    };
    let latestSeq = 0;
    const issue = (readDate: string = state.date, readRange: 7 | 30 = state.range): IssuedRead => {
      latestSeq += 1;
      return {
        seq: latestSeq,
        readDate,
        readRange,
        startedOnRoutinesTab: state.tab === 'routines',
      };
    };
    const canWriteBack = (read: IssuedRead): boolean =>
      shouldWriteBackRoutineRead({
        seq: read.seq,
        latestSeq,
        readDate: read.readDate,
        currentDate: state.date,
        readRange: read.readRange,
        currentRange: state.range,
        startedOnRoutinesTab: read.startedOnRoutinesTab,
        currentTab: state.tab,
      });
    const leaveRoutinesTab = (next: StatsTab): void => {
      state.tab = next;
      if (next !== 'routines') {
        latestSeq += 1;
      }
    };
    return { state, issue, canWriteBack, leaveRoutinesTab };
  }

  it('旧读取在跨夜自动刷新发起后返回：旧成功/旧失败都丢弃，自动刷新结果写回', () => {
    const page = createPageModel({ date: '2026-12-28', range: 30 });
    const oldRead = page.issue();
    page.state.date = '2026-12-29';
    const autoRead = page.issue();

    expect(page.canWriteBack(oldRead)).toBe(false);
    expect(page.canWriteBack(autoRead)).toBe(true);
  });

  it('自动刷新在途时切换范围或手动刷新：旧自动刷新响应丢弃，最新一次读取写回', () => {
    const page = createPageModel({ date: '2026-12-28', range: 7 });
    page.state.date = '2026-12-29';
    const autoRead = page.issue();
    page.state.range = 30;
    const rangeRead = page.issue();
    expect(page.canWriteBack(autoRead)).toBe(false);
    expect(page.canWriteBack(rangeRead)).toBe(true);

    const manualRead = page.issue();
    expect(page.canWriteBack(rangeRead)).toBe(false);
    expect(page.canWriteBack(manualRead)).toBe(true);
  });

  it('连续跨日乱序返回：旧日期读取丢弃，最新日期读取写回', () => {
    const page = createPageModel({ date: '2026-12-28', range: 30 });
    page.state.date = '2026-12-29';
    const firstAuto = page.issue();
    page.state.date = '2026-12-30';
    const secondAuto = page.issue();

    expect(page.canWriteBack(firstAuto)).toBe(false);
    expect(page.canWriteBack(secondAuto)).toBe(true);
  });

  it('离开固定项页签后旧读取丢弃；即使之后切回页签，旧序号也不能写回', () => {
    const page = createPageModel({ date: '2026-12-28', range: 7 });
    const autoRead = page.issue();
    page.leaveRoutinesTab('stats');
    expect(page.canWriteBack(autoRead)).toBe(false);
    page.leaveRoutinesTab('routines');
    expect(page.canWriteBack(autoRead)).toBe(false);
  });

  it('日期回退场景：回退后的旧基准日读取不写回，新日期读取写回', () => {
    const page = createPageModel({ date: '2026-12-29', range: 30 });
    const oldRead = page.issue();
    page.state.date = '2026-12-28';
    const rollbackRead = page.issue();

    expect(page.canWriteBack(oldRead)).toBe(false);
    expect(page.canWriteBack(rollbackRead)).toBe(true);
  });
});
