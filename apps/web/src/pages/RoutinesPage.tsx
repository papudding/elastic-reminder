import { useCallback, useEffect, useRef, useState } from 'react';
import type { Cycle, Task } from '@elastic-reminder/domain';
import { toUserMessage, weekdayOf } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { daysBefore, localDate } from '../app/format';
import { useRefresh, useRegisterRefresh, useTabRead } from '../app/RefreshContext';
import { useLoading } from '../app/LoadingContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { RefreshErrorNotice } from '../components/RefreshErrorNotice';

const SKIP_WINDOW_DAYS = 30;

const CYCLE_LABEL: Record<Cycle, string> = {
  daily: '每天',
  weekday: '周一至周五',
  weekend: '周六周日',
  weekly: '每周',
};

/** 0 = 周日，与 weekdayOf 一致。 */
const WEEKDAY_LABEL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function cycleText(task: Task): string {
  if (task.cycle === null) {
    return '每天';
  }
  if (task.cycle === 'weekly') {
    const days = (task.cycleWeekdays ?? []).length > 0
      ? task.cycleWeekdays ?? []
      : task.cycleWeekday === null || task.cycleWeekday === undefined
        ? []
        : [task.cycleWeekday];
    return days.length === 0 ? "每周" : `每周${days.map((day) => (WEEKDAY_LABEL[day] ?? "").slice(1)).join("")}`;
  }
  return CYCLE_LABEL[task.cycle];
}

/** FR-30～FR-33：每日固定项独立分区，不参与随机抽取。 */
export function RoutinesPage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const { run: withLoading } = useLoading();
  const [routines, setRoutines] = useState<Task[]>([]);
  const [skips, setSkips] = useState<Record<string, number>>({});
  const [threshold, setThreshold] = useState(4);
  const [title, setTitle] = useState('');
  const [cycle, setCycle] = useState<Cycle>('daily');
  const [cycleWeekday, setCycleWeekday] = useState(() => weekdayOf(localDate()));
  const [fixedTime, setFixedTime] = useState('');
  const [category, setCategory] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({});
  const [pendingDelete, setPendingDelete] = useState<Task | null>(null);
  const [pendingDemote, setPendingDemote] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  // 语义占位：规格要求维护「已成功加载过」标记（首次成功后置 true、失败不复位）；
  // 本页首屏失败与刷新失败共用同一条 RefreshErrorNotice（UI 规格 §5.3），当前不参与分支判断。
  const [, setHasLoaded] = useState(false);
  const descRef = useRef<HTMLParagraphElement | null>(null);
  const runRead = useTabRead();

  const readRoutines = useCallback(async () => {
    const today = localDate();
    const from = daysBefore(today, SKIP_WINDOW_DAYS - 1);
    const [list, counts, settings] = await Promise.all([
      container.routines.listRoutines(),
      container.routines.skipCounts(from, today),
      container.settings.getSettings(),
    ]);
    setRoutines(list);
    setSkips(Object.fromEntries(counts.map((item) => [item.taskId, item.count])));
    setThreshold(settings.skipSuggestThreshold);
    setHasLoaded(true);
    setRefreshError(null);
  }, [container]);

  const handleReadError = useCallback((reason: unknown) => {
    setRefreshError(toUserMessage(reason));
  }, []);

  // 对话后自动补读：锁占用时按 R-12 跳过本轮。
  useRefreshOnChat(() => { void runRead(readRoutines).catch(handleReadError); });

  // 首次进入与写操作 bump version 后自动补读：锁占用时按 R-12 跳过本轮。
  useEffect(() => {
    void runRead(readRoutines).catch(handleReadError);
  }, [runRead, readRoutines, handleReadError, version]);

  useRegisterRefresh(async () => {
    try {
      await readRoutines();
    } catch (reason: unknown) {
      handleReadError(reason);
    }
  });

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await withLoading(action);
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
      return;
    }
    setError(null);
    // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
    bump();
  }

  const keyword = query.trim().toLowerCase();
  const visibleRoutines =
    keyword === ''
      ? routines
      : routines.filter((routine) =>
          `${routine.title} ${routine.category ?? ''}`.toLowerCase().includes(keyword),
        );

  return (
    <section className="page page-routines">
      <h2 className="page-title">每日固定项</h2>
      <p className="page-description" ref={descRef}>按天或按周重复的打卡，固定出现在今日列表最前，不占抽取名额。</p>
      <RefreshErrorNotice message={refreshError} afterRef={descRef} />

      <input
        className="input search-input"
        value={query}
        placeholder="搜索固定项的标题或分类"
        aria-label="搜索固定项"
        onChange={(event) => setQuery(event.target.value)}
      />

      {!createOpen ? (
        <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
          添加固定项
        </button>
      ) : (
        <div className="row">
          <input
            className="input"
            value={title}
            placeholder="固定项标题，比如 每天喝水"
            aria-label="新增固定项标题"
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
          <button type="button" className="btn" onClick={() => setCreateOpen(false)}>
            收起
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={title.trim() === ''}
            onClick={() =>
              void run(async () => {
                await container.routines.createRoutine({
                  title,
                  kind: 'routine',
                  cycle,
                  cycleWeekday: cycle === 'weekly' ? cycleWeekday : null,
                  fixedTime: fixedTime === '' ? null : fixedTime,
                  category: category.trim() === '' ? null : category.trim(),
                });
                setTitle('');
                setFixedTime('');
                setCategory('');
                setCreateOpen(false);
              })
            }
          >
            添加
          </button>
        </div>
      )}

      {createOpen && (
        <div className="form routine-setup">
          <div className="form-row">
            <span className="form-label">周期</span>
            <select
              className="input input-cycle"
              aria-label="新增固定项的周期"
              value={cycle}
              onChange={(event) => setCycle(event.target.value as Cycle)}
            >
              <option value="daily">每天</option>
              <option value="weekday">周一至周五</option>
              <option value="weekend">周六周日</option>
              <option value="weekly">每周某天</option>
            </select>
          </div>
          {cycle === 'weekly' && (
            <div className="form-row">
              <span className="form-label">周几</span>
              <div className="chips" role="group" aria-label="每周几">
                {WEEKDAY_LABEL.map((label, weekday) => (
                  <button
                    key={label}
                    type="button"
                    className={`chip${weekday === cycleWeekday ? ' chip-on' : ''}`}
                    aria-pressed={weekday === cycleWeekday}
                    onClick={() => setCycleWeekday(weekday)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="form-row">
            <span className="form-label">分类</span>
            <input
              className="input"
              value={category}
              placeholder="例如 健康"
              aria-label="新增固定项的分类"
              maxLength={20}
              onChange={(event) => setCategory(event.target.value)}
            />
          </div>
          <div className="form-row">
            <span className="form-label">固定时间</span>
            <div>
              <input
                type="time"
                className="input input-time"
                value={fixedTime}
                aria-label="新增固定项的固定时间"
                onChange={(event) => setFixedTime(event.target.value)}
              />
              <p className="form-hint">不填就交给自动排布</p>
            </div>
          </div>
        </div>
      )}

      {error !== null && <p className="notice notice-error">{error}</p>}

      {routines.length === 0 && <div className="empty-state">还没有固定项</div>}

      {routines.length > 0 && visibleRoutines.length === 0 && (
        <div className="empty-state">没有匹配「{query.trim()}」的固定项</div>
      )}

      <div className="routine-grid">
        {visibleRoutines.map((routine) => (
          <article key={routine.id} className="card card-routine">
            <h3 className="card-title">{routine.title}</h3>
            <div className="card-head">
              <span className="tag tag-accent">{cycleText(routine)}</span>
              {routine.category !== null && <span className="tag">{routine.category}</span>}
              {routine.fixedTime !== null && <span className="muted">建议 {routine.fixedTime}</span>}
              {routine.status === 'archived' && <span className="muted">已归档</span>}
              <div className="card-tools">
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-expanded={openCards[routine.id] === true}
                  onClick={() => setOpenCards((current) => ({ ...current, [routine.id]: current[routine.id] !== true }))}
                >
                  {openCards[routine.id] === true ? '收起' : '设置'}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setPendingDemote(routine)}>
                  降级
                </button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => setPendingDelete(routine)}>
                  删除
                </button>
              </div>
            </div>
            <div className="routine-foot">
              <span className="routine-skip">
                近 {SKIP_WINDOW_DAYS} 天跳过 {skips[routine.id] ?? 0} 次
              </span>
              {(skips[routine.id] ?? 0) >= threshold && (
                <button type="button" className="routine-demote" onClick={() => setPendingDemote(routine)}>
                  降级为弹性
                </button>
              )}
            </div>
            {openCards[routine.id] === true && (
            <>
            <label className="routine-note">
              <span className="muted">分类</span>
              <input
                className="input"
                defaultValue={routine.category ?? ''}
                placeholder="例如 健康"
                maxLength={20}
                aria-label={`${routine.title} 的分类`}
                onBlur={(event) => {
                  const value = event.target.value.trim();
                  if (value !== (routine.category ?? '')) {
                    void run(() => container.routines.updateRoutine(routine.id, { category: value === '' ? null : value }));
                  }
                }}
              />
            </label>
            <div className="routine-line">
              <select
                className="input input-cycle"
                value={routine.cycle ?? 'daily'}
                aria-label={`${routine.title} 的重复周期`}
                onChange={(event) => {
                  const next = event.target.value as Cycle;
                  void run(() =>
                    container.routines.setCycle(
                      routine.id,
                      next,
                      next === 'weekly' ? (routine.cycleWeekday ?? weekdayOf(localDate())) : null,
                      localDate(),
                    ),
                  );
                }}
              >
                <option value="daily">每天</option>
                <option value="weekday">周一至周五</option>
                <option value="weekend">周六周日</option>
                <option value="weekly">每周某天</option>
              </select>
              <input
                type="time"
                className="input input-time"
                value={routine.fixedTime ?? ''}
                aria-label={`${routine.title} 的固定时间`}
                onChange={(event) => {
                  const value = event.target.value;
                  void run(() =>
                    container.routines.setFixedTime(routine.id, value === '' ? null : value, localDate()),
                  );
                }}
              />
              {routine.cycle === 'weekly' && (
                <div className="chips chips-inline" role="group" aria-label={`${routine.title} 每周几`}>
                  {WEEKDAY_LABEL.map((label, weekday) => (
                    <button
                      key={label}
                      type="button"
                      className={`chip chip-sm${(routine.cycleWeekdays ?? []).includes(weekday) || ((routine.cycleWeekdays ?? []).length === 0 && routine.cycleWeekday === weekday) ? ' chip-on' : ''}`}
                      aria-pressed={(routine.cycleWeekdays ?? []).includes(weekday)}
                      onClick={() => {
                        const current =
                          (routine.cycleWeekdays ?? []).length > 0
                            ? routine.cycleWeekdays ?? []
                            : routine.cycleWeekday === null || routine.cycleWeekday === undefined
                              ? []
                              : [routine.cycleWeekday];
                        // 至少留一天：否则这条固定项永远不投放。
                        if (current.includes(weekday) && current.length === 1) {
                          return;
                        }
                        const next = current.includes(weekday)
                          ? current.filter((day) => day !== weekday)
                          : [...current, weekday].sort((a, b) => a - b);
                        void run(() =>
                          container.routines.setCycle(routine.id, 'weekly', next[0] ?? null, localDate(), next),
                        );
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="routine-note">
              <span className="muted">备注</span>
              <input
                className="input"
                defaultValue={routine.note}
                placeholder="可选"
                aria-label={`${routine.title} 的备注`}
                onBlur={(event) => {
                  const value = event.target.value.trim();
                  if (value !== routine.note) {
                    void run(() => container.routines.updateRoutine(routine.id, { note: value }));
                  }
                }}
              />
            </label>
            <label className="routine-note">
              <span className="muted">链接</span>
              <input
                className="input"
                defaultValue={routine.url ?? ''}
                placeholder="https://"
                aria-label={`${routine.title} 的链接`}
                onBlur={(event) => {
                  const value = event.target.value.trim();
                  if (value === (routine.url ?? '')) {
                    return;
                  }
                  void run(() =>
                    container.routines.updateRoutine(routine.id, { url: value === '' ? null : value }),
                  );
                }}
              />
            </label>
            </>
            )}
          </article>
        ))}
      </div>

      <ConfirmDialog
        open={pendingDemote !== null}
        title="降级进弹性库"
        message={`把「${pendingDemote?.title ?? ''}」降级为弹性任务？不再每天投放，改为参与抽取。`}
        confirmLabel="降级"
        onCancel={() => setPendingDemote(null)}
        onConfirm={() => {
          const target = pendingDemote;
          setPendingDemote(null);
          if (target !== null) {
            void run(() => container.routines.demoteToFlexible(target.id));
          }
        }}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除固定项"
        message={`确定删除「${pendingDelete?.title ?? ''}」？`}
        confirmLabel="删除"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete;
          setPendingDelete(null);
          if (target !== null) {
            void run(() => container.routines.deleteRoutine(target.id));
          }
        }}
      />
    </section>
  );
}
