import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { BusyBlock } from '@elastic-reminder/domain';
import { buildTimeline, focusScrollTop, type TimelineEntry } from '../app/timeline';

interface DayTimelineProps {
  entries: TimelineEntry[];
  busy: BusyBlock[];
  /** 今天才画时刻线，HH:mm。 */
  now?: string;
  onSelect: (entryId: string) => void;
  /** 拖动任务块改时间：传开始与结束，HH:mm。 */
  onMoveEntry?: (entryId: string, start: string, end: string) => void;
}

const SNAP_MINUTES = 15;
const DRAG_THRESHOLD = 8;
/** 今日时间线默认展示当前时刻前后各 3 小时。 */
const FOCUS_HOURS = 3;

function toMinutes(hhmm: string): number {
  const [hour, minute] = hhmm.split(':').map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

function toHhmm(minutes: number): string {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

export function DayTimeline({ entries, busy, now, onSelect, onMoveEntry }: DayTimelineProps) {
  const layout = buildTimeline(entries, busy, {
    now,
    focusHours: now === undefined ? undefined : FOCUS_HOURS,
  });
  const focusHeight = layout.hourHeight * FOCUS_HOURS * 2;
  const wrapRef = useRef<HTMLDivElement>(null);
  /** 只在进入时间线时聚焦一次，之后不跟用户抢滚动条。 */
  const focusedRef = useRef(false);
  const draggedRef = useRef(false);
  const [drag, setDrag] = useState<{
    id: string;
    startY: number;
    duration: number;
    moved: boolean;
    originStart: number;
    start: number;
    conflict: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    if (now === undefined) {
      focusedRef.current = false;
      return;
    }
    if (focusedRef.current) {
      return;
    }
    const node = wrapRef.current;
    const nowTop = layout.nowTop;
    if (node === null || nowTop === null) {
      return;
    }
    // 时间线上边有 8px 间距，滚动位置一起算进去，时刻线才真正居中。
    // 今日页的 rail 在手机列表视图 / 桌面加载中可能是 display:none：这时 clientHeight 是 0，
    // 先别把 focusedRef 置 true，等它真正有高度（切到时间线 / 拖宽到桌面）再聚焦一次。
    const focusOnce = (): boolean => {
      if (focusedRef.current || node.clientHeight === 0) {
        return false;
      }
      node.scrollTop = focusScrollTop(nowTop + 8, node.clientHeight, layout.totalHeight + 8);
      focusedRef.current = true;
      return true;
    };
    if (focusOnce()) {
      return;
    }
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    // 隐藏（0 高）→ 可见（或尺寸变化）时 ResizeObserver 会回调；聚焦一次后断开，之后不抢滚动条。
    const observer = new ResizeObserver(() => {
      if (focusOnce()) {
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [layout.nowTop, layout.totalHeight, now]);

  function handlePointerDown(event: React.PointerEvent<HTMLButtonElement>, block: { id: string; start: string; end: string }): void {
    if (onMoveEntry === undefined) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      id: block.id,
      startY: event.clientY,
      duration: toMinutes(block.end) - toMinutes(block.start),
      moved: false,
      originStart: toMinutes(block.start),
      start: toMinutes(block.start),
      conflict: false,
    });
  }

  function handlePointerMove(event: React.PointerEvent<HTMLButtonElement>): void {
    if (drag === null) {
      return;
    }
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(deltaY) < DRAG_THRESHOLD) {
      return;
    }
    const deltaMinutes = Math.round((deltaY / layout.hourHeight) * 60 / SNAP_MINUTES) * SNAP_MINUTES;
    const start = Math.min(1440 - drag.duration, Math.max(0, drag.originStart + deltaMinutes));
    const end = start + drag.duration;
    const conflict = layout.blocks.some((other) => {
      if (other.id === drag.id || other.point === true) {
        return false;
      }
      const otherStart = toMinutes(other.start);
      const otherEnd = toMinutes(other.end);
      return start < otherEnd && end > otherStart;
    });
    setDrag({ ...drag, moved: true, start, conflict });
  }

  function handlePointerUp(): void {
    if (drag === null) {
      return;
    }
    draggedRef.current = drag.moved;
    if (drag.moved && !drag.conflict && onMoveEntry !== undefined) {
      onMoveEntry(drag.id, toHhmm(drag.start), toHhmm(drag.start + drag.duration));
    }
    setDrag(null);
  }


  return (
    <div
      ref={wrapRef}
      className={now === undefined ? 'timeline-wrap' : 'timeline-wrap timeline-focus'}
      style={now === undefined ? undefined : ({ '--timeline-focus-height': `${focusHeight}px` } as CSSProperties)}
    >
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
              onClick={() => {
                if (draggedRef.current) {
                  draggedRef.current = false;
                  return;
                }
                onSelect(block.id);
              }}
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
              {block.note !== undefined && block.note !== '' && (
                <span className="timeline-busy-note">{block.note}</span>
              )}
            </div>
          ) : (
            <button
              key={block.id}
              type="button"
              onClick={() => {
                if (draggedRef.current) {
                  draggedRef.current = false;
                  return;
                }
                onSelect(block.id);
              }}
              onPointerDown={(event) => {
                if (block.kind === 'entry') {
                  handlePointerDown(event, block);
                }
              }}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={() => setDrag(null)}
              style={{
                top: drag?.id === block.id ? (drag.start - layout.startMinute) * (layout.hourHeight / 60) : block.top,
                height: block.height,
                left: `calc(${(block.lane / block.lanes) * 100}% + 2px)`,
                width: `calc(${100 / block.lanes}% - 4px)`,
              }}
              className={
                drag?.id === block.id && drag.moved
                  ? `timeline-block timeline-${block.tone}${drag.conflict ? ' timeline-conflict' : ' timeline-dragging'}`
                  : `timeline-block timeline-${block.tone}`
              }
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
