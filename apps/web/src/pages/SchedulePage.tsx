import { useCallback, useEffect, useRef, useState } from 'react';
import type { BusyBlock, DayContext, Task } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh, useRegisterRefresh, useTabLatestRead, useTabRead } from '../app/RefreshContext';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { localDate } from '../app/format';
import { splitEndedBlocks, upcomingRows } from '../app/ended';
import { WEEKDAY_LABELS, weekdayOf, weeklyOccurrences } from '../app/recurrence';
import { DayTimeline } from '../components/DayTimeline';
import { DateStrip } from '../components/DateStrip';
import { PageColumns } from '../components/PageColumns';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { RefreshErrorNotice } from '../components/RefreshErrorNotice';

const UPCOMING_DAYS = 7;

const REMIND_OPTIONS = [
  { value: '', label: '不提醒' },
  { value: '0', label: '到点提醒' },
  { value: '5', label: '提前 5 分钟' },
  { value: '10', label: '提前 10 分钟' },
  { value: '30', label: '提前 30 分钟' },
];

function shiftDate(date: string, days: number): string {
  const parts = date.split('-').map(Number);
  const next = new Date(Date.UTC(parts[0] ?? 1970, (parts[1] ?? 1) - 1, (parts[2] ?? 1) + days));
  return next.toISOString().slice(0, 10);
}

function dayLabel(date: string): string {
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][
    new Date(`${date}T00:00:00Z`).getUTCDay()
  ];
  return `${date.slice(5)} ${weekday}`;
}

/** 当前时刻，HH:mm。 */
function currentTime(): string {
  return new Date().toTimeString().slice(0, 5);
}

interface Draft {
  label: string;
  note: string;
  start: string;
  end: string;
  allDay: boolean;
  remind: string;
  weekly: boolean;
  weekdays: number[];
}

const EMPTY_DRAFT: Draft = {
  label: '',
  note: '',
  start: '09:00',
  end: '10:00',
  allDay: false,
  remind: '10',
  weekly: false,
  weekdays: [],
};

/** 需求 P3：按日期维护忙碌时段（日程），带备注、全天、提醒提前量。 */
export function SchedulePage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const [date, setDateState] = useState(() => localDate());
  // 参数变更同步刷新最新日期引用：旧日期发起、尚未返回的读取据此判定过期，不写回新日期状态。
  const latestDateRef = useRef(date);
  const setDate = useCallback((next: string) => {
    latestDateRef.current = next;
    setDateState(next);
  }, []);
  /** 每分钟对一次表：到点的日程自己从列表里收起来，不用手动刷新。 */
  const [now, setNow] = useState(currentTime);
  const [contexts, setContexts] = useState<DayContext[]>([]);
  const [blocks, setBlocks] = useState<BusyBlock[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);

  // 点“编辑”时表单可能不在视口里：滚上去并把光标放进标题。
  useEffect(() => {
    if (editingId === null) return;
    formRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    titleRef.current?.focus({ preventScroll: true });
    titleRef.current?.select();
  }, [editingId]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(currentTime()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [formOpen, setFormOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<BusyBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  // 语义占位：规格要求维护「已成功加载过」标记（首次成功后置 true、失败不复位）；
  // 本页首屏失败与刷新失败共用同一条 RefreshErrorNotice（UI 规格 §5.3），当前不参与分支判断。
  const [, setHasLoaded] = useState(false);
  const [dueTasks, setDueTasks] = useState<Task[]>([]);
  const descRef = useRef<HTMLParagraphElement | null>(null);
  const runRead = useTabRead();
  const runLatestRead = useTabLatestRead();

  // 「加一段」在表单收起时也能点：表单刚挂载时 ref 还是 null，展开后再把光标放进标题。
  useEffect(() => {
    if (!formOpen || editingId !== null) return;
    titleRef.current?.focus({ preventScroll: true });
  }, [formOpen, editingId]);

  const readSchedule = useCallback(async () => {
    const today = localDate();
    const end = shiftDate(today, UPCOMING_DAYS - 1);
    // 三路全部成功才一次性写入，失败不留下半更新。
    const [range, current, pool] = await Promise.all([
      container.dayContext.listRange(today, end),
      container.dayContext.getContext(date),
      container.taskPool.listPool(),
    ]);
    // 旧日期响应不得写回新日期界面；最新日期的读取由读锁待补读落地。
    if (latestDateRef.current !== date) {
      return;
    }
    setContexts(range);
    setBlocks(current.busyBlocks);
    // 「接下来 7 天」里也把约期任务带上，一眼看全。
    setDueTasks(pool.filter((task) => task.dueDate && task.dueDate >= today && task.dueDate <= end));
    setHasLoaded(true);
    setRefreshError(null);
  }, [container, date]);

  // 旧日期读取的失败不写回新日期界面：只有失败读取对应的日期仍是当前最新日期时才显示错误条。
  const handleReadError = useCallback((failedDate: string, reason: unknown) => {
    if (latestDateRef.current !== failedDate) {
      return;
    }
    setRefreshError(toUserMessage(reason));
  }, []);

  // 对话后自动补读：锁占用时按 R-12 跳过本轮。
  useRefreshOnChat(() => {
    void runRead(readSchedule).catch((reason) => handleReadError(date, reason));
  });

  // 日期变更驱动读取：必须落地最新日期；锁被占用时登记待补读，前一轮结束后自动补跑。
  useEffect(() => {
    void runLatestRead(readSchedule).catch((reason) => handleReadError(date, reason));
  }, [runLatestRead, readSchedule, date, handleReadError]);

  // 写操作 bump version 后的自动补读：锁占用时跳过本轮，失败不自动重试。
  const versionRef = useRef(version);
  useEffect(() => {
    if (versionRef.current === version) {
      return;
    }
    versionRef.current = version;
    void runRead(readSchedule).catch((reason) => handleReadError(date, reason));
  }, [version, runRead, readSchedule, date, handleReadError]);

  useRegisterRefresh(async () => {
    const startedDate = date;
    try {
      await readSchedule();
    } catch (reason: unknown) {
      handleReadError(startedDate, reason);
    }
  });

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
      return;
    }
    setError(null);
    // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
    bump();
  }

  const remindValue = draft.remind === '' ? null : Number(draft.remind);
  const today = localDate();
  // 今天的日程过了结束时间就收起来；翻到过去的日期时照常全显示。
  const { active: activeBlocks, ended: endedBlocks } = splitEndedBlocks(blocks, { date, today, now });
  const upcoming = upcomingRows(contexts, dueTasks, { today, now });
  // 时间线卡片头右侧：这天所有忙碌时段的首末时刻。
  const blockSpan =
    blocks.length > 0
      ? `${blocks.map((block) => block.start).sort()[0]} — ${blocks.map((block) => block.end).sort().at(-1)}`
      : '';

  function beginEdit(block: BusyBlock): void {
    setEditingId(block.id);
    setFormOpen(true);
    setDraft({
      label: block.label,
      note: block.note,
      start: block.start,
      end: block.end,
      allDay: block.allDay,
      remind: block.remindMinutes === null ? '' : String(block.remindMinutes),
      weekly: false,
      weekdays: [],
    });
  }

  function resetDraft(): void {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
  }

  function toggleWeekday(day: number): void {
    // 连点多个周几时用函数式更新，避免拿到过期的 draft。
    setDraft((current) => ({
      ...current,
      weekdays: current.weekdays.includes(day)
        ? current.weekdays.filter((item) => item !== day)
        : [...current.weekdays, day].sort((a, b) => a - b),
    }));
  }

  /** 重复日程只是「同一天加一份」，所以一次提交就是多次 add。 */
  function occurrencesForDraft(): string[] {
    if (!draft.weekly) {
      return [date];
    }
    const picks = draft.weekdays.length > 0 ? draft.weekdays : [weekdayOf(date)];
    return weeklyOccurrences(date, picks, 8);
  }

  function alreadyThere(day: string, payload: { label: string; start: string; end: string }): boolean {
    const context = contexts.find((item) => item.date === day);
    return (
      context?.busyBlocks.some(
        (block) => block.label === payload.label && block.start === payload.start && block.end === payload.end,
      ) ?? false
    );
  }

  function blockCard(block: BusyBlock) {
    return (
      <article key={block.id} className="card">
        <div className="card-head">
          <span className="badge">{block.allDay ? '全天' : `${block.start}–${block.end}`}</span>
          {block.source === 'calendar' && <span className="badge">日历</span>}
          {block.remindPaused && <span className="badge">提醒已暂停</span>}
          {block.remindMinutes !== null && (
            <span className="muted">{block.remindMinutes === 0 ? '到点提醒' : `提前 ${block.remindMinutes} 分钟提醒`}</span>
          )}
        </div>
        <h3 className="card-title">{block.label === '' ? '（未命名）' : block.label}</h3>
        {block.note !== '' && <p className="muted">{block.note}</p>}
        <div className="card-actions">
          {block.remindMinutes !== null && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                void run(() =>
                  container.dayContext.updateBusyBlock(date, block.id, {
                    remindPaused: !block.remindPaused,
                  }),
                )
              }
            >
              {block.remindPaused ? '恢复提醒' : '暂停提醒'}
            </button>
          )}
          <button type="button" className="btn" onClick={() => beginEdit(block)}>
            编辑
          </button>
          <button type="button" className="btn btn-danger" onClick={() => setPendingDelete(block)}>
            删除
          </button>
        </div>
      </article>
    );
  }

  return (
    <section className="page page-schedule">
      <div className="page-head">
        <div className="page-head-main">
          <h2 className="page-title">日程</h2>
          <p className="page-sub">{dayLabel(date)} · {blocks.length} 段忙碌</p>
        </div>
        {date !== today && (
          <button type="button" className="btn" onClick={() => setDate(today)}>
            今天
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            // 表单收起时先展开，再让下面那个 effect 把光标放进标题。
            setFormOpen(true);
            titleRef.current?.focus();
          }}
        >
          加一段
        </button>
      </div>
      <p className="page-description" ref={descRef}>会议、外出这类占时间的安排。这里维护，抽取和排布都会避开。</p>
      <RefreshErrorNotice message={refreshError} afterRef={descRef} />

      <PageColumns
        railLabel="接下来 7 天"
        primary={
          <>
            <DateStrip date={date} onChange={setDate} />

            {error !== null && <p className="notice notice-error">{error}</p>}

            {formOpen || editingId !== null ? (
            <div className="card" ref={formRef}>
              <div className="card-head">
                <span className="badge">{editingId === null ? '加一段' : '编辑中'}</span>
                <span className="muted">{dayLabel(date)}</span>
              </div>
              <input
                className="input"
                ref={titleRef}
                value={draft.label}
                placeholder="标题，比如 开发供应链技术小组月会"
                aria-label="日程标题"
                onChange={(event) => setDraft({ ...draft, label: event.target.value })}
              />
              <div className="form">
                <div className="form-row">
                  <span className="form-label">时段</span>
                  <label className="schedule-check">
                    <input
                      type="checkbox"
                      checked={draft.allDay}
                      onChange={(event) => setDraft({ ...draft, allDay: event.target.checked })}
                    />
                    <span className="muted">全天</span>
                  </label>
                  {!draft.allDay && (
                    <div className="form-times">
                      <input
                        type="time"
                        className="input input-time"
                        value={draft.start}
                        aria-label="开始时间"
                        onChange={(event) => setDraft({ ...draft, start: event.target.value })}
                      />
                      <span className="muted">—</span>
                      <input
                        type="time"
                        className="input input-time"
                        value={draft.end}
                        aria-label="结束时间"
                        onChange={(event) => setDraft({ ...draft, end: event.target.value })}
                      />
                    </div>
                  )}
                </div>
                <div className="form-row">
                  <span className="form-label">提醒</span>
                  <select
                    className="input"
                    value={draft.remind}
                    aria-label="提醒"
                    onChange={(event) => setDraft({ ...draft, remind: event.target.value })}
                  >
                    {REMIND_OPTIONS.map((option) => (
                      <option key={option.label} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="form">
                <div className="form-row">
                  <span className="form-label">备注</span>
                  <input
                    className="input"
                    value={draft.note}
                    placeholder="可选：地址、参会人、要带的东西"
                    aria-label="日程备注"
                    onChange={(event) => setDraft({ ...draft, note: event.target.value })}
                  />
                </div>
              </div>
              {editingId === null && (
                <div className="form-row">
                  <span className="form-label">重复</span>
                  <div className="form-inline">
                  <select
                    className="input input-repeat"
                    value={draft.weekly ? 'weekly' : 'none'}
                    aria-label="重复"
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        weekly: event.target.value === 'weekly',
                        weekdays: draft.weekdays,
                      })
                    }
                  >
                    <option value="none">不重复</option>
                    <option value="weekly">每周</option>
                  </select>
                  {draft.weekly && (
                    <div className="chip-row">
                      {WEEKDAY_LABELS.map((label, day) => (
                        <button
                          key={label}
                          type="button"
                          className={draft.weekdays.includes(day) ? 'chip chip-on' : 'chip'}
                          onClick={() => toggleWeekday(day)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                  </div>
                </div>
              )}
              {draft.weekly && editingId === null && (
                <p className="muted">会把未来 8 周里选中的周几都加上，每天单独存：改某一天不影响其他天。</p>
              )}
              <div className="card-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={draft.label.trim() === ''}
                  onClick={() =>
                    void run(async () => {
                      const payload = {
                        label: draft.label.trim(),
                        note: draft.note.trim(),
                        start: draft.allDay ? '00:00' : draft.start,
                        end: draft.allDay ? '23:59' : draft.end,
                        allDay: draft.allDay,
                        remindMinutes: remindValue,
                      };
                      if (editingId === null) {
                        const days = occurrencesForDraft();
                        let added = 0;
                        for (const day of days) {
                          if (alreadyThere(day, payload)) {
                            continue;
                          }
                          await container.dayContext.addBusyBlock(day, payload);
                          added += 1;
                        }
                        if (days.length > 1) {
                          setError(`已加到 ${added} 天${added === 0 ? '（这些天已经有一样的日程）' : ''}`);
                        }
                      } else {
                        await container.dayContext.updateBusyBlock(date, editingId, payload);
                      }
                      resetDraft();
                      if (editingId === null) {
                        setFormOpen(false);
                      }
                    })
                  }
                >
                  {editingId === null ? '加进去' : '保存'}
                </button>
                {editingId !== null && (
                  <button type="button" className="btn" onClick={resetDraft}>
                    取消
                  </button>
                )}
              </div>
            </div>
            ) : null}

            {blocks.length > 0 && (
              <article className="card">
                <div className="card-head card-head-static">
                  <span className="muted">这天的时间线</span>
                  <span className="muted timeline-span">{blockSpan}</span>
                </div>
                <div className="timeline-wrap">
                  <DayTimeline
                    entries={[]}
                    busy={blocks}
                    now={date === today ? now : undefined}
                    onSelect={() => {}}
                  />
                </div>
              </article>
            )}

            {blocks.length === 0 && <div className="empty-state">这天还没有安排</div>}
            {blocks.length > 0 && activeBlocks.length === 0 && <div className="empty-state">今天的日程都结束了</div>}
            {activeBlocks.map(blockCard)}
            {endedBlocks.length > 0 && (
              <details className="ended-fold">
                <summary>今天已结束 {endedBlocks.length} 段</summary>
                {endedBlocks.map(blockCard)}
              </details>
            )}
          </>
        }
        rail={
          <>
            <h3 className="section-title">接下来 {UPCOMING_DAYS} 天</h3>
            {upcoming.length === 0 && <p className="muted">这几天都没有安排。</p>}
            {upcoming.length > 0 && (
              <div className="card card-list">
                {upcoming.map((row) => {
                  const labels = [
                    ...row.blocks.map((block) => block.label || (block.allDay ? '全天' : block.start)),
                    ...row.due.map((task) => `约期·${task.title}${task.dueTime ? ` ${task.dueTime}` : ''}`),
                  ];
                  return (
                    <button
                      key={row.date}
                      type="button"
                      className="upcoming-row"
                      onClick={() => setDate(row.date)}
                    >
                      <span>{dayLabel(row.date)}</span>
                      <span className="muted">{labels.join('、')}</span>
                      <span className="muted">
                        {row.blocks.length} 段{row.due.length > 0 ? ` · ${row.due.length} 约期` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        }
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除这段日程"
        message={`删除「${pendingDelete?.label ?? ''}」？`}
        confirmLabel="删除"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete;
          setPendingDelete(null);
          if (target !== null) {
            void run(() => container.dayContext.removeBusyBlock(date, target.id));
          }
        }}
      />
    </section>
  );
}
