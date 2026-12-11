import { useCallback, useEffect, useState } from 'react';
import type { Cycle, DayContext, DayType, DrawCandidate, Task, TodayItem } from '@elastic-reminder/domain';
import { isRoutineActive, toUserMessage } from '@elastic-reminder/domain';
import { slotChoices, unselectedToBusyBlocks } from '../app/freeSlots';
import { useContainer } from '../app/ContainerContext';
import { localDate } from '../app/format';
import { useRefresh } from '../app/RefreshContext';
import { groupChildren } from '../app/tasks';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TodayCard } from '../components/TodayCard';

export function TodayPage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const [date] = useState(() => localDate());
  const [items, setItems] = useState<TodayItem[]>([]);
  const [context, setContext] = useState<DayContext | null>(null);
  const [children, setChildren] = useState<Record<string, Task[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<DrawCandidate[]>([]);
  const [busyStart, setBusyStart] = useState('09:00');
  const [busyEnd, setBusyEnd] = useState('10:00');
  const [busyLabel, setBusyLabel] = useState('');
  const [drawNotice, setDrawNotice] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [slotSelection, setSlotSelection] = useState<Set<string> | null>(null);

  const load = useCallback(async () => {
    await container.schedule.recommendSlots(date);
    const [todayItems, dayContext, allTasks] = await Promise.all([
      container.today.getToday(date),
      container.dayContext.getContext(date),
      container.taskPool.listPool(),
    ]);
    setItems(
      todayItems.filter(
        (item) =>
          item.entry.source !== 'routine' ||
          isRoutineActive(item.task.cycle ?? 'daily', date, dayContext),
      ),
    );
    setContext(dayContext);
    setChildren(groupChildren(allTasks));
  }, [container, date]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await container.dailyFlow.openDay(date);
        if (!cancelled) {
          await load();
        }
      } catch (reason: unknown) {
        if (!cancelled) {
          setError(toUserMessage(reason));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [container, date, load]);

  useEffect(() => {
    void load().catch((reason: unknown) => setError(toUserMessage(reason)));
  }, [load, version]);

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
      setError(null);
      await load();
      bump();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  async function openReplacePicker(entryId: string): Promise<void> {
    setReplaceTarget(entryId);
    setCandidates(await container.draw.listCandidates());
  }

  const hasFlexible = items.some((item) => item.entry.source !== 'routine');

  return (
    <section className="page">
      <div className="page-head">
        <h2 className="page-title">今日 · {date}</h2>
        <button type="button" className="btn" onClick={() => setConfirmClose(true)}>
          今日完成
        </button>
      </div>

      {context !== null && (
        <div className="row">
          <span className="muted">日类型</span>
          {(['workday', 'weekend'] as DayType[]).map((type) => (
            <button
              key={type}
              type="button"
              className={context.dayType === type ? 'chip chip-on' : 'chip'}
              onClick={() => void run(() => container.dayContext.setDayType(date, type))}
            >
              {type === 'workday' ? '上班日' : '周末'}
            </button>
          ))}
        </div>
      )}

      {context !== null && (
        <div className="row">
          <span className="muted">今天哪几个时段有空</span>
          {slotChoices(context.busyBlocks).map((choice) => {
            const selected = slotSelection === null ? !choice.occupied : slotSelection.has(choice.key);
            return (
              <button
                key={choice.key}
                type="button"
                className={selected ? 'chip chip-on' : 'chip'}
                disabled={choice.occupied}
                onClick={() =>
                  setSlotSelection((current) => {
                    const next = new Set(current ?? slotChoices(context.busyBlocks).filter((item) => !item.occupied).map((item) => item.key));
                    if (next.has(choice.key)) {
                      next.delete(choice.key);
                    } else {
                      next.add(choice.key);
                    }
                    return next;
                  })
                }
              >
                {choice.label}
                {choice.occupied ? '（已占用）' : ''}
              </button>
            );
          })}
          {slotSelection !== null && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                void run(async () => {
                  const choices = slotChoices(context.busyBlocks);
                  for (const block of unselectedToBusyBlocks(choices, slotSelection)) {
                    await container.dayContext.addBusyBlock(date, block);
                  }
                  setSlotSelection(null);
                })
              }
            >
              按勾选抽取
            </button>
          )}
        </div>
      )}

      {context !== null && (
        <div className="row">
          <span className="muted">周期</span>
          {([
            { value: null, label: '跟随自然' },
            { value: 'daily', label: '按每天' },
            { value: 'weekday', label: '按工作日' },
            { value: 'weekend', label: '按周末' },
          ] as { value: Cycle | null; label: string }[]).map((option) => (
            <button
              key={option.label}
              type="button"
              className={context.cycleOverride === option.value ? 'chip chip-on' : 'chip'}
              onClick={() =>
                void run(async () => {
                  await container.dayContext.setCycleOverride(date, option.value);
                  await container.routines.materializeForDate(date);
                })
              }
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {error !== null && <p className="notice notice-error">{error}</p>}

      {items.length === 0 && <div className="empty-state">今天还没有任务，去库里抽一条</div>}

      {items.map((item) => (
        <TodayCard
          key={item.entry.id}
          item={item}
          subtasks={children[item.task.id] ?? []}
          onComplete={() => void run(() => container.today.completeEntry(date, item.entry.id))}
          onReturn={() => void run(() => container.today.returnToPool(date, item.entry.id))}
          onReplace={() => void openReplacePicker(item.entry.id)}
          onProgress={(value) => void run(() => container.taskPool.setProgress(item.task.id, value))}
          onToggleSubtask={(subtaskId, done) =>
            void run(() => container.taskPool.toggleSubtask(subtaskId, done))
          }
          onSkip={() => void run(() => container.today.skipEntry(date, item.entry.id))}
          onSetSlot={(slot) => void run(() => container.today.setEntrySlot(date, item.entry.id, slot))}
        />
      ))}

      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={drawing}
          onClick={() =>
            void run(async () => {
              // AI 问模型在队列外，最长 15 秒；期间给反馈并挡住重复点击。
              setDrawing(true);
              try {
                const result = await container.draw.draw(date);
                setDrawNotice(result.reasons[date] ?? result.reasons.fallback ?? null);
              } finally {
                setDrawing(false);
              }
            })
          }
        >
          {drawing ? '抽取中…' : '去库里抽新的'}
        </button>
        {!hasFlexible && <span className="muted">今天还没有弹性任务</span>}
      </div>
      {drawNotice !== null && <p className="notice">{drawNotice}</p>}

      <ConfirmDialog
        open={confirmClose}
        title="今日完成？"
        message="没做完的任务会带着进度回到任务库，今日列表会清空。"
        confirmLabel="确认收工"
        onConfirm={() => {
          setConfirmClose(false);
          void run(() => container.dailyFlow.closeDay(date));
        }}
        onCancel={() => setConfirmClose(false)}
      />

      {replaceTarget !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="换一条">
          <div className="sheet">
            <h3>换成库里的哪一条</h3>
            {candidates.length === 0 && <p className="muted">库里没有可换的任务</p>}
            <ul className="picker">
              {candidates.map((candidate) => (
                <li key={candidate.task.id}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const target = replaceTarget;
                      setReplaceTarget(null);
                      void run(() => container.today.replaceEntry(date, target, candidate.task.id));
                    }}
                  >
                    {candidate.parent !== null
                      ? `${candidate.parent.title} · 第 ${candidate.stepIndex} 步：${candidate.task.title}`
                      : candidate.task.title}
                  </button>
                </li>
              ))}
            </ul>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setReplaceTarget(null)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      <h3 className="section-title">忙碌时段</h3>
      {context !== null && context.busyBlocks.length === 0 && (
        <p className="muted">今天没有忙碌时段，抽取不受限</p>
      )}
      {context?.busyBlocks.map((block) => (
        <div key={block.id} className="row">
          <span>
            {block.start}–{block.end} {block.label}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => void run(() => container.dayContext.removeBusyBlock(date, block.id))}
          >
            删除
          </button>
        </div>
      ))}

      <div className="row">
        <input className="input" value={busyStart} onChange={(event) => setBusyStart(event.target.value)} />
        <input className="input" value={busyEnd} onChange={(event) => setBusyEnd(event.target.value)} />
        <input
          className="input"
          value={busyLabel}
          placeholder="例如 上午有会"
          onChange={(event) => setBusyLabel(event.target.value)}
        />
        <button
          type="button"
          className="btn"
          onClick={() =>
            void run(async () => {
              await container.dayContext.addBusyBlock(date, {
                start: busyStart,
                end: busyEnd,
                label: busyLabel,
              });
              setBusyLabel('');
            })
          }
        >
          添加
        </button>
      </div>
    </section>
  );
}
