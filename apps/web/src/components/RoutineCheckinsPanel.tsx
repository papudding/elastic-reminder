import { useRef } from 'react';
import type { RoutineCheckinReport, RoutineCheckinWindowDays } from '@elastic-reminder/domain';
import {
  ROUTINE_STATUS_LABELS,
  ROUTINE_TODAY_STATUS_LABELS,
  formatCheckinRate,
  formatCheckinTime,
} from '../app/routineCheckins';
import { RefreshErrorNotice } from './RefreshErrorNotice';

export interface RoutineCheckinsPanelProps {
  range: RoutineCheckinWindowDays;
  report: RoutineCheckinReport | null;
  loading: boolean;
  error: string | null;
}

/** 固定项打卡小节：标题下方挂刷新错误条，按加载/空/报告状态渲染既有文案与结构。 */
export function RoutineCheckinsPanel({ range, report, loading, error }: RoutineCheckinsPanelProps) {
  const anchorRef = useRef<HTMLHeadingElement | null>(null);
  return (
    <>
      <h3 className="section-title" ref={anchorRef}>固定项打卡</h3>
      <RefreshErrorNotice message={error} afterRef={anchorRef} />
      {loading && report === null ? (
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
      ) : report === null ? null : report.summaries.length === 0 ? (
        <div className="empty-state">近 {range} 天没有固定项打卡记录</div>
      ) : (
        <>
          <h3 className="section-title">固定项汇总</h3>
          <ul className="routine-summary-list">
            {report.summaries.map((summary) => (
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
            {report.details.map((detail) => (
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
  );
}
