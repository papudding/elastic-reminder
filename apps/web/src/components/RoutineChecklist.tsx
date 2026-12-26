import { useState } from 'react';
import type { TodayItem } from '@elastic-reminder/domain';
import type { AckInfo } from '../data/ackClient';
import { needsStartConfirm, splitStartConfirm } from '../app/routineOrder';
import type { HapticTrigger } from '../app/useHapticFeedback';

interface RoutineChecklistProps {
  items: TodayItem[];
  onHaptic: HapticTrigger;
  /** 有分类时按分类分段显示，未分类排最后。 */
  group?: boolean;
  acks: Map<string, AckInfo>;
  onCheck: (item: TodayItem) => void;
  onSkip: (item: TodayItem) => void;
  onConfirmStart: (entryId: string) => void;
}

function minutesOf(hhmm: string): number {
  const [hour, minute] = hhmm.split(':').map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

/** 固定项的结束时刻：有排布时段用结束点，否则按固定时间 + 30 分钟估。 */
function endMinuteOf(item: TodayItem): number | null {
  if (item.entry.recommendedSlot !== null) return minutesOf(item.entry.recommendedSlot.end);
  if (item.task.fixedTime !== null) return minutesOf(item.task.fixedTime) + 30;
  return null;
}

function clockOf(iso: string | null): string {
  if (iso === null) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 固定项多了以后，一条卡片一个太占地；这里收成一张打卡清单。 */
export function RoutineChecklist({
  items,
  group = false,
  acks,
  onCheck,
  onSkip,
  onConfirmStart,
  onHaptic,
}: RoutineChecklistProps) {
  const [pendingSkip, setPendingSkip] = useState<string | null>(null);
  // 每个分类各自可折叠，记住哪些被手动收起。
  const [closed, setClosed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('elastic-reminder.routine-closed') ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  function toggleGroup(name: string): void {
    setClosed((current) => {
      const next = current.includes(name) ? current.filter((item) => item !== name) : [...current, name];
      try {
        localStorage.setItem('elastic-reminder.routine-closed', JSON.stringify(next));
      } catch {
        // 存不了就算了，下次默认展开。
      }
      return next;
    });
  }
  if (items.length === 0) return null;

  // 到点提醒等着确认的条目先摘出来：分类再深、再折叠也挡不住它。
  const { pending, rest } = splitStartConfirm(items, acks);

  const groups: { name: string; list: TodayItem[] }[] = [];
  if (group) {
    const byName = new Map<string, TodayItem[]>();
    for (const item of rest) {
      const name = item.task.category ?? '';
      const list = byName.get(name) ?? [];
      list.push(item);
      byName.set(name, list);
    }
    for (const [name, list] of [...byName.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'zh')))) {
      groups.push({ name: name === '' ? '未分类' : name, list });
    }
  } else {
    groups.push({ name: '', list: rest });
  }

  function row(item: TodayItem) {
        const ack = acks.get(item.entry.id) ?? null;
        // 跟「到点提醒」同一个口径：今天挪过时段就显示新时段，没排时段才退回固定时间。
        const time = item.entry.recommendedSlot?.start ?? item.task.fixedTime ?? '今天之内';
        const showConfirm = needsStartConfirm(ack);
        const meta =
          ack?.status === 'confirmed'
            ? `已开始 ${clockOf(ack.confirmedAt)}`
            : showConfirm && ack !== null
              ? `已提醒 ${ack.attempts}/5`
              : time;
        const end = endMinuteOf(item);
        const now = new Date();
        const overdue =
          item.entry.completedAt === null &&
          end !== null &&
          now.getHours() * 60 + now.getMinutes() > end;
        return (
          <div
            key={item.entry.id}
            id={`entry-${item.entry.id}`}
            className={overdue ? 'routine-row routine-row-overdue' : 'routine-row'}
          >
            <div className="routine-main">
              <span className="routine-title">{item.task.title}</span>
              <span className="routine-meta">
                {meta}
                {overdue && <span className="routine-overdue"> · 已过期</span>}
              </span>
              {item.task.note !== '' && <span className="routine-note-text">{item.task.note}</span>}
            </div>
            <div className="routine-actions">
              {showConfirm && (
                <button
                  className="btn btn-sm"
                  onClick={(event) => {
                    onHaptic('confirm-start', event.currentTarget);
                    onConfirmStart(item.entry.id);
                  }}
                >
                  确认开始
                </button>
              )}
              <button
                className="btn btn-sm routine-hit"
                onClick={(event) => {
                  onHaptic('check-in', event.currentTarget);
                  onCheck(item);
                }}
              >
                打卡
              </button>
              {pendingSkip === item.entry.id ? (
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    setPendingSkip(null);
                    onSkip(item);
                  }}
                  title="再点一次确认：今天不再显示"
                >
                  确认隐藏
                </button>
              ) : (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setPendingSkip(item.entry.id);
                    window.setTimeout(() => setPendingSkip(null), 3000);
                  }}
                  title="今天不再显示"
                >
                  隐藏
                </button>
              )}
              {item.task.url !== null && item.task.url !== undefined && item.task.url !== '' && (
                <a className="btn btn-sm" href={item.task.url} target="_blank" rel="noreferrer noopener">
                  打开
                </a>
              )}

            </div>
          </div>
        );
  }

  return (
    <div className="routine-check">
      {pending.length > 0 && (
        <section className="routine-group routine-group-confirm">
          <div className="routine-group-head">
            <span>待确认开始</span>
            <span className="muted">{pending.length}</span>
          </div>
          {pending.map(row)}
        </section>
      )}
      {groups.map((entry) => (
        <section key={entry.name} className="routine-group">
          {entry.name !== '' ? (
            <button
              type="button"
              className="routine-group-head routine-group-toggle"
              onClick={() => toggleGroup(entry.name)}
              aria-expanded={!closed.includes(entry.name)}
            >
              <span className={`caret${closed.includes(entry.name) ? '' : ' caret-open'}`} aria-hidden="true">
                ›
              </span>
              <span>{entry.name}</span>
              <span className="muted">{entry.list.length}</span>
            </button>
          ) : null}
          {!closed.includes(entry.name) && entry.list.map(row)}
        </section>
      ))}
    </div>
  );
}
