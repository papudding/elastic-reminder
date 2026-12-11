import { useCallback, useEffect, useState } from 'react';
import type { WeeklyCompletion } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';
import { localDate } from '../app/format';

const RANGES = [4, 8, 12];

/** FR-80：按周展示实际完成量，便于调整抽取数量与节奏。 */
export function StatsPage() {
  const container = useContainer();
  const { version } = useRefresh();
  const [weeks, setWeeks] = useState<WeeklyCompletion[]>([]);
  const [range, setRange] = useState(4);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - (range * 7 - 1));
    setWeeks(await container.stats.weeklyCompletion(localDate(from), localDate(to)));
  }, [container, range]);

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

      {weeks.length === 0 && <div className="empty-state">这段时间还没有记录</div>}

      {weeks.map((week) => {
        const ratio = week.drawnCount > 0 ? Math.round((week.completedCount / week.drawnCount) * 100) : null;
        return (
          <article key={week.weekStart} className="card">
            <div className="card-head">
              <span className="badge">{week.weekStart} 周</span>
              {ratio !== null && <span className="muted">完成率 {ratio}%</span>}
            </div>
            <p>
              抽 {week.drawnCount} 条 · 完成 {week.completedCount} 条
            </p>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${Math.min(ratio ?? 0, 100)}%` }} />
            </div>
          </article>
        );
      })}
    </section>
  );
}