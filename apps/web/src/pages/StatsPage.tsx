import { useCallback, useEffect, useRef, useState } from 'react';
import type { PoolHealth, RoutineCheckinReport, TodayItem, WeeklyCompletion } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { barHeight } from '../app/barGeometry';
import { useContainer } from '../app/ContainerContext';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { localDate } from '../app/format';
import { createLocalDateWatcher } from '../app/localDateWatcher';
import {
  shouldTriggerRoutineAutoRefresh,
  shouldWriteBackRoutineRead,
  type StatsTab,
} from '../app/routineAutoRefresh';
import {
  ROUTINE_STATUS_LABELS,
  ROUTINE_TODAY_STATUS_LABELS,
  formatCheckinRate,
  formatCheckinTime,
} from '../app/routineCheckins';
import { useRefresh, useRegisterRefresh, useTabLatestRead, useTabRead } from '../app/RefreshContext';
import { PageColumns } from '../components/PageColumns';
import { RefreshErrorNotice } from '../components/RefreshErrorNotice';

const RANGES = [4, 8, 12];
const ROUTINE_RANGES = [7, 30] as const;
type RoutineRange = (typeof ROUTINE_RANGES)[number];

interface RoutineReadDescriptor {
  seq: number;
  requestedDate: string;
  requestedRange: RoutineRange;
  startedOnRoutinesTab: boolean;
}

/** FR-80 / FR-81：按周完成量与库健康度；新增固定项打卡统计与逐日明细。 */
export function StatsPage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const [weeks, setWeeks] = useState<WeeklyCompletion[]>([]);
  const [tab, setTabState] = useState<StatsTab>('stats');
  const tabRef = useRef<StatsTab>('stats');
  const [health, setHealth] = useState<PoolHealth | null>(null);
  const [range, setRangeState] = useState(4);
  // 参数变更同步刷新最新范围引用：旧范围发起、尚未返回的读取据此判定过期，不写回新范围状态。
  const latestRangeRef = useRef(range);
  const setRange = useCallback((next: number) => {
    latestRangeRef.current = next;
    setRangeState(next);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  // 语义占位：规格要求维护「已成功加载过」标记（首次成功后置 true、失败不复位）；
  // 本页首屏失败与刷新失败共用同一条 RefreshErrorNotice（UI 规格 §5.3），当前不参与分支判断。
  const [, setHasLoaded] = useState(false);
  const [checkedIn, setCheckedIn] = useState<TodayItem[]>([]);
  const descRef = useRef<HTMLParagraphElement | null>(null);
  const routineAnchorRef = useRef<HTMLHeadingElement | null>(null);

  const [routineRange, setRoutineRange] = useState<RoutineRange>(7);
  const routineRangeRef = useRef<RoutineRange>(7);
  const [routineReport, setRoutineReport] = useState<RoutineCheckinReport | null>(null);
  const routineReportRef = useRef<RoutineCheckinReport | null>(null);
  const [routineLoading, setRoutineLoading] = useState(false);
  const [routineError, setRoutineError] = useState<string | null>(null);
  const routineErrorRef = useRef<string | null>(null);
  // 固定项读取的单调序号：进入/离开页签、切换范围、重读、自动刷新都自增，旧响应据此整次丢弃。
  const routineSeqRef = useRef(0);

  const runRead = useTabRead();
  const runLatestRead = useTabLatestRead();

  // 旧时间范围读取的失败不写回新范围界面：只有失败读取对应的范围仍是当前最新范围时才显示错误条。
  const handleReadError = useCallback((failedRange: number, reason: unknown) => {
    if (latestRangeRef.current !== failedRange) {
      return;
    }
    setRefreshError(toUserMessage(reason));
  }, []);

  const undo = async (item: TodayItem): Promise<void> => {
    try {
      await container.today.revertEntry(localDate(), item.entry.id);
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
      return;
    }
    // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
    bump();
  };

  const readStats = useCallback(async () => {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - (range * 7 - 1));
    // 三路全部成功后再一次性写入，第三路失败也不留下半更新。
    const [weekly, poolHealth, checked] = await Promise.all([
      container.stats.weeklyCompletion(localDate(from), localDate(to)),
      container.stats.poolHealth(),
      container.today.completedRoutines(localDate()),
    ]);
    // 旧时间范围响应不得写回新范围界面；最新范围的读取由读锁待补读落地。
    if (latestRangeRef.current !== range) {
      return;
    }
    setWeeks(weekly);
    setHealth(poolHealth);
    setCheckedIn(checked);
    setHasLoaded(true);
    setRefreshError(null);
  }, [container, range]);

  const applyRoutineReport = useCallback((report: RoutineCheckinReport | null): void => {
    routineReportRef.current = report;
    setRoutineReport(report);
  }, []);

  const applyRoutineError = useCallback((message: string | null): void => {
    routineErrorRef.current = message;
    setRoutineError(message);
  }, []);

  const readRoutines = useCallback(
    async (read: RoutineReadDescriptor): Promise<void> => {
      const { seq, requestedDate, requestedRange, startedOnRoutinesTab } = read;
      try {
        const report = await container.stats.routineCheckins(requestedDate, requestedRange);
        if (
          !shouldWriteBackRoutineRead({
            seq,
            latestSeq: routineSeqRef.current,
            readDate: requestedDate,
            currentDate: localDate(),
            readRange: requestedRange,
            currentRange: routineRangeRef.current,
            startedOnRoutinesTab,
            currentTab: tabRef.current,
          })
        ) {
          return;
        }
        applyRoutineReport(report);
        setRoutineLoading(false);
        applyRoutineError(null);
      } catch (reason: unknown) {
        if (
          !shouldWriteBackRoutineRead({
            seq,
            latestSeq: routineSeqRef.current,
            readDate: requestedDate,
            currentDate: localDate(),
            readRange: requestedRange,
            currentRange: routineRangeRef.current,
            startedOnRoutinesTab,
            currentTab: tabRef.current,
          })
        ) {
          return;
        }
        setRoutineLoading(false);
        applyRoutineError(toUserMessage(reason));
      }
    },
    [applyRoutineError, applyRoutineReport, container],
  );

  const startRoutineRead = useCallback(
    (requestedRange: RoutineRange, requestedDate: string = localDate()): Promise<void> => {
      const seq = routineSeqRef.current + 1;
      routineSeqRef.current = seq;
      return readRoutines({
        seq,
        requestedDate,
        requestedRange,
        startedOnRoutinesTab: tabRef.current === 'routines',
      });
    },
    [readRoutines],
  );

  const beginRoutineRead = useCallback(
    (nextRange: RoutineRange): void => {
      routineRangeRef.current = nextRange;
      setRoutineRange(nextRange);
      applyRoutineReport(null);
      applyRoutineError(null);
      setRoutineLoading(true);
      void startRoutineRead(nextRange);
    },
    [applyRoutineError, applyRoutineReport, startRoutineRead],
  );

  const rereadRoutines = useCallback((): Promise<void> => {
    const requestedRange = routineRangeRef.current;
    // 写后重读/刷新保留已展示内容与错误条；只有既无内容也无错误时才显示加载占位。
    if (routineReportRef.current === null && routineErrorRef.current === null) {
      setRoutineLoading(true);
    }
    return startRoutineRead(requestedRange);
  }, [startRoutineRead]);

  const triggerAutoRefresh = useCallback(
    (currentDate: string): void => {
      const visible = typeof document !== 'undefined' && document.visibilityState === 'visible';
      if (
        !shouldTriggerRoutineAutoRefresh({
          currentDate,
          reportToday: routineReportRef.current?.today ?? null,
          tab: tabRef.current,
          visible,
        })
      ) {
        return;
      }
      // 已有报告或错误条时保留现状，不显示加载占位；仅在全新首读时置加载。
      if (routineReportRef.current === null && routineErrorRef.current === null) {
        setRoutineLoading(true);
      }
      // 自动刷新直接发起新读取并同步自增序号：不经过会跳过的 runRead / runLatestRead。
      void startRoutineRead(routineRangeRef.current, currentDate);
    },
    [startRoutineRead],
  );

  const selectTab = useCallback(
    (next: StatsTab): void => {
      const previous = tabRef.current;
      if (next === previous) {
        return;
      }
      tabRef.current = next;
      setTabState(next);
      if (next === 'routines') {
        beginRoutineRead(7);
        return;
      }
      if (previous === 'routines') {
        routineSeqRef.current += 1;
        applyRoutineReport(null);
        applyRoutineError(null);
        setRoutineLoading(false);
      }
    },
    [applyRoutineError, applyRoutineReport, beginRoutineRead],
  );

  const selectRoutineRange = useCallback(
    (next: RoutineRange): void => {
      if (tabRef.current !== 'routines' || routineRangeRef.current === next) {
        return;
      }
      beginRoutineRead(next);
    },
    [beginRoutineRead],
  );

  // 只在固定项打卡页签选中时观察本地日期变化与可见性恢复；离开页签或卸载即停止。
  useEffect(() => {
    if (tab !== 'routines') {
      return;
    }
    const watcher = createLocalDateWatcher(
      {
        now: () => new Date(),
        localDateOf: localDate,
        isVisible: () => typeof document !== 'undefined' && document.visibilityState === 'visible',
        setTimer: (callback, delayMs) => window.setTimeout(callback, delayMs),
        clearTimer: (id) => window.clearTimeout(id),
        onVisibilityChange: (listener) => {
          document.addEventListener('visibilitychange', listener);
          return () => document.removeEventListener('visibilitychange', listener);
        },
        onFocus: (listener) => {
          window.addEventListener('focus', listener);
          return () => window.removeEventListener('focus', listener);
        },
      },
      {
        onDateChange: (nextDate) => triggerAutoRefresh(nextDate),
        onVisible: (currentDate) => triggerAutoRefresh(currentDate),
      },
    );
    watcher.start();
    return () => watcher.stop();
  }, [tab, triggerAutoRefresh]);

  // 对话后自动补读：锁占用时按 R-12 跳过本轮。
  useRefreshOnChat(() => {
    if (tabRef.current === 'routines') {
      void runRead(() => rereadRoutines());
      return;
    }
    void runRead(readStats).catch((reason) => handleReadError(range, reason));
  });

  // 时间范围变更驱动读取：必须落地最新范围；锁被占用时登记待补读，前一轮结束后自动补跑。
  useEffect(() => {
    void runLatestRead(readStats).catch((reason) => handleReadError(range, reason));
  }, [runLatestRead, readStats, range, handleReadError]);

  // 写操作 bump version 后的自动补读：锁占用时跳过本轮，失败不自动重试。
  const versionRef = useRef(version);
  useEffect(() => {
    if (versionRef.current === version) {
      return;
    }
    versionRef.current = version;
    if (tabRef.current === 'routines') {
      void runRead(() => rereadRoutines());
      return;
    }
    void runRead(readStats).catch((reason) => handleReadError(range, reason));
  }, [version, runRead, readStats, range, handleReadError, rereadRoutines]);

  useRegisterRefresh(async () => {
    if (tabRef.current === 'routines') {
      await rereadRoutines();
      return;
    }
    const startedRange = range;
    try {
      await readStats();
    } catch (reason: unknown) {
      handleReadError(startedRange, reason);
    }
  });

  // 柱高按「每周完成量」定标：卡片的标题和总数都只看 completedCount，所以分母也取它。
  const maxCompleted = Math.max(...weeks.map((week) => week.completedCount), 1);

  return (
    <section className="page page-stats">
      <h2 className="page-title">统计复盘</h2>
      <p className="page-description" ref={descRef}>按周看完成量，调整抽取数量与节奏。完成数不含固定项打卡。</p>
      <RefreshErrorNotice message={tab === 'routines' ? null : refreshError} afterRef={descRef} />

      {tab !== 'routines' && (
        <div className="row">
          {RANGES.map((option) => (
            <button
              key={option}
              type="button"
              className={range === option ? 'chip chip-on' : 'chip'}
              onClick={() => setRange(option)}
            >
              近 {option} 周
            </button>
          ))}
        </div>
      )}

      {error !== null && <p className="notice notice-error">{error}</p>}

      <div className="chips item-tabs" role="tablist" aria-label="统计分组">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'stats'}
          className={tab === 'stats' ? 'chip chip-on' : 'chip'}
          onClick={() => selectTab('stats')}
        >
          统计
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'today'}
          className={tab === 'today' ? 'chip chip-on' : 'chip'}
          onClick={() => selectTab('today')}
        >
          今天打过的卡 {checkedIn.length}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'routines'}
          className={tab === 'routines' ? 'chip chip-on' : 'chip'}
          onClick={() => selectTab('routines')}
        >
          固定项打卡
        </button>
      </div>

      {tab === 'routines' && (
        <>
          <div className="row" role="group" aria-label="固定项打卡范围">
            {ROUTINE_RANGES.map((option) => (
              <button
                key={option}
                type="button"
                className={routineRange === option ? 'chip chip-on' : 'chip'}
                onClick={() => selectRoutineRange(option)}
              >
                近 {option} 天
              </button>
            ))}
          </div>
          <h3 className="section-title" ref={routineAnchorRef}>固定项打卡</h3>
          <RefreshErrorNotice message={routineError} afterRef={routineAnchorRef} />
          {routineLoading && routineReport === null ? (
            <>
              <p className="sr-only">正在读取固定项打卡记录…</p>
              <div className="today-skeleton" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="card skeleton-card">
                    <div className="skeleton-block skeleton-line" />
                    <div className="skeleton-block skeleton-line skeleton-line-short" />
                  </div>
                ))}
              </div>
            </>
          ) : routineReport === null ? null : routineReport.summaries.length === 0 ? (
            <div className="empty-state">近 {routineRange} 天没有固定项打卡记录</div>
          ) : (
            <>
              <h3 className="section-title">固定项汇总</h3>
              <ul className="routine-summary-list">
                {routineReport.summaries.map((summary) => (
                  <li key={summary.taskId} className="card">
                    <div className="card-head card-head-static">
                      <span className="muted">今日状态</span>
                      <span className="badge">{ROUTINE_TODAY_STATUS_LABELS[summary.todayStatus]}</span>
                      <span className="muted">打卡率 {formatCheckinRate(summary.completionRate)}</span>
                    </div>
                    <h4 className="card-title">{summary.title}</h4>
                    <p className="routine-metrics">
                      <span>应打卡 <strong>{summary.dueDays}</strong> 天</span>
                      <span>已打卡 <strong>{summary.completedDays}</strong> 天</span>
                      <span>未打卡 <strong>{summary.missedDays}</strong> 天</span>
                    </p>
                  </li>
                ))}
              </ul>
              <h3 className="section-title">逐日明细</h3>
              <ul className="undo-list">
                {routineReport.details.map((detail) => (
                  <li key={`${detail.taskId}:${detail.date}`} className="undo-row routine-detail-row">
                    <span className="routine-detail-date">{detail.date}</span>
                    <span className="undo-title">{detail.title}</span>
                    <span className="badge">{ROUTINE_STATUS_LABELS[detail.status]}</span>
                    {detail.status === 'completed' && detail.completedAt !== null && (
                      <span className="routine-detail-time">{formatCheckinTime(detail.completedAt)}</span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {tab === 'today' && (
      <>
      <h3 className="section-title">今天打过的卡</h3>
      {checkedIn.length === 0 ? (
        <p className="muted">今天还没有打卡。打错了卡可以到这里退回。</p>
      ) : (
        <ul className="undo-list">
          {checkedIn.map((item) => (
            <li key={item.entry.id} className="undo-row">
              <span className="undo-title">{item.task.title}</span>
              <span className="muted">
                {item.entry.completedAt === null
                  ? ''
                  : new Date(item.entry.completedAt).toLocaleTimeString('zh-CN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    })}
              </span>
              <button type="button" className="btn btn-xs" onClick={() => void undo(item)}>
                撤销打卡
              </button>
            </li>
          ))}
        </ul>
      )}

      </>
      )}

      {tab === 'stats' && (
        <PageColumns
          railLabel="库健康度"
          primary={
            <>
              {weeks.length > 0 ? (
                <article className="card chart-card">
                  <div className="card-head card-head-static">
                    <span className="muted">每周完成量</span>
                    <span className="chart-total">
                      共 {weeks.reduce((sum, week) => sum + week.completedCount, 0)} 条
                    </span>
                  </div>
                  <div className="chart-bars">
                    {weeks.map((week, index) => {
                      const isLast = index === weeks.length - 1;
                      return (
                        <div key={week.weekStart} className="chart-bar-col">
                          <span className="chart-bar-value">{week.completedCount}</span>
                          <span
                            className={isLast ? 'chart-bar is-current' : 'chart-bar'}
                            style={{ height: barHeight(week.completedCount, maxCompleted) }}
                          />
                          <span className="chart-bar-label">{week.weekStart.slice(5)}</span>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ) : (
                <div className="empty-state">这段时间还没有记录</div>
              )}
            </>
          }
          rail={
            health === null ? null : (
              <article className="card">
                <div className="card-head">
                  <span className="badge">库健康度</span>
                  {health.totalCount > 0 && (
                    <span className="muted">滞留占比 {Math.round(health.staleRatio * 100)}%</span>
                  )}
                </div>
                <p className="stat-line">
                  <strong>{health.totalCount}</strong> 条在库 · 超过一年没触动 <strong>{health.staleCount}</strong> 条
                </p>
                {health.totalCount > 0 && (
                  <div className="progress progress-slim">
                    <div className="progress-bar" style={{ width: `${Math.min(health.staleRatio * 100, 100)}%` }} />
                  </div>
                )}
              </article>
            )
          }
        />
      )}
    </section>
  );
}
