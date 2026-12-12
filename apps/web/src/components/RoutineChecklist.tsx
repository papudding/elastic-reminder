import type { TodayItem } from '@elastic-reminder/domain';
import type { AckInfo } from '../data/ackClient';

interface RoutineChecklistProps {
  items: TodayItem[];
  acks: Map<string, AckInfo>;
  onCheck: (item: TodayItem) => void;
  onSkip: (item: TodayItem) => void;
  onConfirmStart: (entryId: string) => void;
}

function clockOf(iso: string | null): string {
  if (iso === null) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 固定项多了以后，一条卡片一个太占地；这里收成一张打卡清单。 */
export function RoutineChecklist({ items, acks, onCheck, onSkip, onConfirmStart }: RoutineChecklistProps) {
  if (items.length === 0) return null;
  return (
    <section className="routine-check">
      <header className="routine-check-head">
        <span className="badge">固定项</span>
        <span className="muted">{items.length} 项待打卡</span>
      </header>
      {items.map((item) => {
        const ack = acks.get(item.entry.id) ?? null;
        const time = item.task.fixedTime ?? (item.entry.recommendedSlot ? '今天之内' : '今天之内');
        const meta =
          ack?.status === 'confirmed'
            ? `已开始 ${clockOf(ack.confirmedAt)}`
            : ack?.status === 'pending' && ack.attempts > 0
              ? `已提醒 ${ack.attempts}/5`
              : time;
        const showConfirm = ack?.status === 'pending' && ack.attempts > 0;
        return (
          <div key={item.entry.id} id={`entry-${item.entry.id}`} className="routine-row">
            <div className="routine-main">
              <span className="routine-title">{item.task.title}</span>
              <span className="routine-meta">{meta}</span>
              {item.task.note !== '' && <span className="routine-note">{item.task.note}</span>}
            </div>
            <div className="routine-actions">
              {showConfirm && (
                <button className="btn btn-sm" onClick={() => onConfirmStart(item.entry.id)}>
                  确认开始
                </button>
              )}
              <button className="btn btn-sm btn-primary" onClick={() => onCheck(item)}>
                打卡
              </button>
              <button className="btn btn-sm" onClick={() => onSkip(item)} title="今天不再显示">
                隐藏
              </button>
              {item.task.url !== null && item.task.url !== undefined && item.task.url !== '' && (
                <a className="btn btn-sm" href={item.task.url} target="_blank" rel="noreferrer noopener">
                  打开
                </a>
              )}

            </div>
          </div>
        );
      })}
    </section>
  );
}
