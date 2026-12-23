import { useCallback, useEffect, useRef, useState } from 'react';
import type { PoolHealth, TodayItem, WeeklyCompletion } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { barHeight } from '../app/barGeometry';
import { useContainer } from '../app/ContainerContext';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { localDate } from '../app/format';
import { useRefresh, useRegisterRefresh, useTabRead } from '../app/RefreshContext';
import { PageColumns } from '../components/PageColumns';
import { RefreshErrorNotice } from '../components/RefreshErrorNotice';

const RANGES = [4, 8, 12];

/** FR-80 / FR-81：按周完成量与库健康度。 */
export function StatsPage() {
  const container = useContainer();
  const { version } = useRefresh();
  const [weeks, setWeeks] = useState<WeeklyCompletion[]>([]);
  const [tab, setTab] = useState<'stats' | 'today'>('stats');
  const [health, setHealth] = useState<PoolHealth | null>(null);
  const [range, setRange] = useState(4);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [, setHasLoaded] = useState(false);
  const [checkedIn, setCheckedIn] = useState<TodayItem[]>([]);
  const { bump } = useRefresh();
  const descRef = useRef<HTMLParagraphElement | null>(null);
  const runRead = useTabRead();

  const readCheckedIn = useCallback(async () => {
    setCheckedIn(await container.today.completedRoutines(localDate()));
  }, [container]);

  const handleReadError = useCallback((reason: unknown) => {
    setRefreshError(toUserMessage(reason));
  }, []);

  const undo = async (item: TodayItem): Promise<void> => {
    try {
      await container.today.revertEntry(localDate(), item.entry.id);
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
      return;
    }
    await runRead(readCheckedIn).catch(handleReadError);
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
    setWeeks(weekly);
    setHealth(poolHealth);
    setCheckedIn(checked);
    setHasLoaded(true);
    setRefreshError(null);
  }, [container, range]);

  useRefreshOnChat(() => { void runRead(readStats).catch(handleReadError); });

  useEffect(() => {
    void runRead(readStats).catch(handleReadError);
  }, [runRead, readStats, handleReadError, version]);

  useRegisterRefresh(async () => {
    try {
      await readStats();
    } catch (reason: unknown) {
      handleReadError(reason);
    }
  });

  // 柱高按「每周完成量」定标：卡片的标题和总数都只看 completedCount，所以分母也取它。
  const maxCompleted = Math.max(...weeks.map((week) => week.completedCount), 1);

  return (
    <section className="page page-stats">
      <h2 className="page-title">统计复盘</h2>
      <p className="page-description" ref={descRef}>按周看完成量，调整抽取数量与节奏。完成数不含固定项打卡。</p>
      <RefreshErrorNotice message={refreshError} afterRef={descRef} />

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

      {error !== null && <p className="notice notice-error">{error}</p>}

      <div className="chips item-tabs" role="tablist" aria-label="统计分组">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'stats'}
          className={tab === 'stats' ? 'chip chip-on' : 'chip'}
          onClick={() => setTab('stats')}
        >
          统计
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'today'}
          className={tab === 'today' ? 'chip chip-on' : 'chip'}
          onClick={() => setTab('today')}
        >
          今天打过的卡 {checkedIn.length}
        </button>
      </div>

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