import { useCallback, useEffect, useState } from 'react';
import type { PoolHealth, WeeklyCompletion } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { useRefresh } from '../app/RefreshContext';
import { localDate } from '../app/format';

const RANGES = [4, 8, 12];

/** FR-80 / FR-81：按周完成量与库健康度。 */
export function StatsPage() {
  const container = useContainer();
  const { version } = useRefresh();
  const [weeks, setWeeks] = useState<WeeklyCompletion[]>([]);
  const [health, setHealth] = useState<PoolHealth | null>(null);
  const [range, setRange] = useState(4);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - (range * 7 - 1));
    const [weekly, poolHealth] = await Promise.all([
      container.stats.weeklyCompletion(localDate(from), localDate(to)),
      container.stats.poolHealth(),
    ]);
    setWeeks(weekly);
    setHealth(poolHealth);
  }, [container, range]);

  useRefreshOnChat(() => { void load(); });

  useEffect(() => {
    void load().catch((reason: unknown) => setError(toUserMessage(reason)));
  }, [load, version]);

  return (
    <section className="page">
      <h2 className="page-title">统计复盘</h2>
      <p className="page-description">按周看完成量，调整抽取数量与节奏。完成数不含固定项打卡。</p>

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

      {health !== null && (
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
      )}

      {weeks.length === 0 && <div className="empty-state">这段时间还没有记录</div>}

      {weeks.map((week) => {
        const ratio = week.drawnCount > 0 ? Math.round((week.completedCount / week.drawnCount) * 100) : null;
        return (
          <article key={week.weekStart} className="card">
            <div className="card-head">
              <span className="badge">{week.weekStart} 周</span>
              {ratio !== null && <span className="muted">完成率 {ratio}%</span>}
            </div>
            <p className="stat-line">
              <strong>{week.drawnCount}</strong> 条抽出 · <strong>{week.completedCount}</strong> 条完成
            </p>
            <div className="progress progress-slim">
              <div className="progress-bar" style={{ width: `${Math.min(ratio ?? 0, 100)}%` }} />
            </div>
          </article>
        );
      })}
    </section>
  );
}