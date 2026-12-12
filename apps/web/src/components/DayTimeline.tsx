import type { BusyBlock } from '@elastic-reminder/domain';
import { buildTimeline, type TimelineEntry } from '../app/timeline';

interface DayTimelineProps {
  entries: TimelineEntry[];
  busy: BusyBlock[];
  /** 今天才画时刻线，HH:mm。 */
  now?: string;
  onSelect: (entryId: string) => void;
}

export function DayTimeline({ entries, busy, now, onSelect }: DayTimelineProps) {
  const layout = buildTimeline(entries, busy, { now });

  return (
    <div className="timeline-wrap">
      <div className="timeline" style={{ height: layout.totalHeight }}>
        {layout.hours.map((hour) => (
          <div key={hour.minute} className="timeline-hour" style={{ top: hour.top }}>
            <span className="timeline-hour-label">{hour.label}</span>
          </div>
        ))}

        {layout.blocks.map((block) =>
          block.point === true ? (
            <button
              key={block.id}
              type="button"
              className="timeline-point"
              style={{ top: block.top }}
              onClick={() => onSelect(block.id)}
            >
              <span className="timeline-point-dot" aria-hidden="true" />
              <span className="timeline-point-title">{block.title}</span>
              <span className="timeline-point-time muted">{block.start}</span>
            </button>
          ) : block.kind === 'busy' ? (
            <div
              key={block.id}
              className="timeline-busy"
              style={{ top: block.top, height: block.height }}
              title={block.title}
            >
              <span className="timeline-busy-label">{block.title === '' ? '忙碌' : block.title}</span>
            </div>
          ) : (
            <button
              key={block.id}
              type="button"
              className={`timeline-block timeline-${block.tone}`}
              style={{
                top: block.top,
                height: block.height,
                left: `calc(${(block.lane / block.lanes) * 100}% + 2px)`,
                width: `calc(${100 / block.lanes}% - 4px)`,
              }}
              onClick={() => onSelect(block.id)}
              title={`${block.start}–${block.end} ${block.title}`}
            >
              <span className="timeline-title">{block.title}</span>
              <span className="timeline-time">
                {block.start}–{block.end}
              </span>
            </button>
          ),
        )}

        {layout.nowTop !== null && (
          <div className="timeline-now" style={{ top: layout.nowTop }} aria-hidden="true">
            <span className="timeline-now-dot" />
          </div>
        )}
      </div>

      {layout.unscheduled.length > 0 && (
        <p className="muted timeline-unscheduled">还有 {layout.unscheduled.length} 条没排时段，切回列表处理。</p>
      )}
    </div>
  );
}
