import { useEffect, useRef, useState } from 'react';
import type { Task, TimeSlot, TodayItem } from '@elastic-reminder/domain';
import { completeMode } from '../app/completion';
import { clampProgress, progressToast, saveFailureMessage } from '../app/progressFeedback';
import { QUICK_SWAP_DISTANCE } from '../app/quickSwap';
import { canRemoveSubtask } from '../app/tasks';
import { useToast } from '../app/ToastContext';
import type { HapticTrigger } from '../app/useHapticFeedback';
import type { AckInfo } from '../data/ackClient';

const SOURCE_LABEL: Record<TodayItem['entry']['source'], string> = {
  routine: '固定项',
  draw: '今日抽取',
  manual: '手动加入',
};

function hhmmOf(iso: string | null): string {
  if (iso === null) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

interface TodayCardProps {
  item: TodayItem;
  onHaptic: HapticTrigger;
  subtasks: Task[];
  onComplete: () => void;
  onRequestComplete: (progress: number) => void;
  onReturn: () => void;
  onReplace: () => void;
  /** 落库成功返回 true；失败时卡片自己转「未保存」。 */
  onProgress: (value: number) => Promise<boolean>;
  onToggleSubtask: (subtaskId: string, done: boolean) => void;
  /** 在今日卡片里直接拆一步；返回是否成功，失败时保留输入内容。 */
  onAddSubtask: (title: string) => Promise<boolean>;
  onRemoveSubtask: (subtaskId: string) => void;
  onSkip: () => void;
  onSetSlot: (slot: TimeSlot | null) => void;
  /** FR-91：下拉到底换一条。 */
  onQuickSwap: () => void;
  /** 固定项到点提醒的确认状态；没推过提醒时为空。 */
  ack?: AckInfo | null;
  /** 建议时段已经过去还没完成。 */
  overdue?: boolean;
  onConfirmStart?: () => void;
}

/** FR-90 / FR-91：打开即可操作的单列卡片。 */
export function TodayCard({
  item,
  onHaptic,
  subtasks,
  onComplete,
  onRequestComplete,
  onReturn,
  onReplace,
  onProgress,
  onToggleSubtask,
  onAddSubtask,
  onRemoveSubtask,
  onSkip,
  onSetSlot,
  onQuickSwap,
  ack = null,
  overdue = false,
  onConfirmStart,
}: TodayCardProps) {
  const { task, parent, stepIndex, entry } = item;
  const isRoutine = entry.source === 'routine';
  const [adjusting, setAdjusting] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [savingSubtask, setSavingSubtask] = useState(false);
  const [closing, setClosing] = useState(false);
  const [draftStart, setDraftStart] = useState(entry.recommendedSlot?.start ?? '09:00');
  const [draftEnd, setDraftEnd] = useState(entry.recommendedSlot?.end ?? '10:00');
  const [pull, setPull] = useState(0);
  const dragStart = useRef<number | null>(null);
  /**
   * 进度先改本地再写服务端：点 +10 立刻动，连点只发一次写。
   * 服务端回包后由 props 校正一次。
   */
  const [progress, setProgress] = useState(task.progress);
  const progressRef = useRef(task.progress);
  const pendingProgress = useRef(false);
  const flushTimer = useRef<number | null>(null);
  const { show } = useToast();
  const [unsaved, setUnsaved] = useState<{ delta: number; previous: number } | null>(null);
  const unsavedRef = useRef<{ delta: number; previous: number } | null>(null);
  /** 在途写入：完成/请求完成前要先等它落库，否则卡片先离场、库里还是旧值。 */
  const lastWrite = useRef<Promise<boolean> | null>(null);

  function markUnsaved(next: { delta: number; previous: number } | null): void {
    unsavedRef.current = next;
    setUnsaved(next);
  }

  useEffect(() => {
    if (!pendingProgress.current) {
      progressRef.current = task.progress;
      setProgress(task.progress);
    }
  }, [task.progress]);

  useEffect(() => () => {
    if (flushTimer.current !== null) {
      window.clearTimeout(flushTimer.current);
    }
  }, []);

  // done 和 archived 都算子任务已勾完，其余算未勾。
  const unfinishedSubtasks = subtasks.filter(
    (subtask) => subtask.status !== 'done' && subtask.status !== 'archived',
  ).length;
  const mode = completeMode(progress, subtasks.length, unfinishedSubtasks);
  const blockedTitle =
    unfinishedSubtasks > 0
      ? '先勾完子任务'
      : '子任务都勾完了但进度没同步，取消再勾一次任一子任务';

  async function flushProgress(): Promise<boolean> {
    // 等完在途写入；等的同时可能又排了一次写，循环到没有为止（有上限防死循环）。
    for (let round = 0; round < 3 && lastWrite.current !== null; round += 1) {
      const inFlight = lastWrite.current;
      lastWrite.current = null;
      if (!(await inFlight)) {
        return false;
      }
    }
    if (!pendingProgress.current) {
      return unsavedRef.current === null;
    }
    pendingProgress.current = false;
    if (flushTimer.current !== null) {
      window.clearTimeout(flushTimer.current);
      flushTimer.current = null;
    }
    const ok = await onProgress(progressRef.current);
    if (ok) {
      markUnsaved(null);
      return true;
    }
    markUnsaved({ delta: 0, previous: unsavedRef.current?.previous ?? progressRef.current });
    return false;
  }

  function bumpProgress(delta: number): void {
    // 用 ref 累加：同一帧里连点两次也能各算一次，不依赖上一次渲染的 state。
    const previous = progressRef.current;
    const next = clampProgress(previous, delta);
    if (next === previous) {
      return;
    }
    progressRef.current = next;
    setProgress(next);
    pendingProgress.current = true;
    if (flushTimer.current !== null) {
      window.clearTimeout(flushTimer.current);
    }
    flushTimer.current = window.setTimeout(() => {
      flushTimer.current = null;
      pendingProgress.current = false;
      lastWrite.current = persist(next, delta, previous).catch(() => false);
    }, 260);
  }

  async function persist(next: number, delta: number, previous: number): Promise<boolean> {
    const ok = await onProgress(next);
    if (ok) {
      markUnsaved(null);
      if (delta !== 0) {
        const toast = progressToast(delta);
        show({
          text: toast.text,
          actionLabel: toast.actionLabel,
          onAction: () => {
            progressRef.current = previous;
            setProgress(previous);
            void onProgress(previous);
          },
        });
      }
      return true;
    }
    markUnsaved({ delta, previous });
    return false;
  }

  /** 先播完离场动画再真正提交；写入失败就留下，等用户点重试。 */
  function finish(): void {
    if (closing) {
      return;
    }
    void (async () => {
      const ok = await flushProgress();
      if (!ok) {
        return;
      }
      setClosing(true);
      window.setTimeout(onComplete, 200);
    })();
  }

  async function requestComplete(): Promise<void> {
    if (closing) {
      return;
    }
    const ok = await flushProgress();
    if (!ok) {
      return;
    }
    onRequestComplete(progressRef.current);
  }

  /** 下拉手势：抓住卡片头往下拖，松手超过阈值就换一条。 */
  function startPull(event: React.PointerEvent<HTMLDivElement>): void {
    if (isRoutine || closing) {
      return;
    }
    // 卡头里的按钮自己处理点击：一旦接管指针，pointer capture 会把 click 从按钮上抢走。
    if (event.target instanceof Element && event.target.closest('button, a, input, select') !== null) {
      return;
    }
    dragStart.current = event.clientY;
    setPull(0);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePull(event: React.PointerEvent<HTMLDivElement>): void {
    if (dragStart.current === null) {
      return;
    }
    const distance = event.clientY - dragStart.current;
    setPull(distance > 0 ? Math.min(distance, QUICK_SWAP_DISTANCE * 1.6) : 0);
  }

  function endPull(): void {
    if (dragStart.current === null) {
      return;
    }
    const distance = pull;
    dragStart.current = null;
    setPull(0);
    if (distance >= QUICK_SWAP_DISTANCE) {
      onQuickSwap();
    }
  }

  function openAdjust(): void {
    setDraftStart(entry.recommendedSlot?.start ?? '09:00');
    setDraftEnd(entry.recommendedSlot?.end ?? '10:00');
    setAdjusting(true);
  }

  /** 拆一步：进度先 flush，免得重新拉数据时把刚点的 +10 覆盖回去。 */
  async function submitSubtask(): Promise<void> {
    const title = subtaskTitle.trim();
    if (title === '' || savingSubtask) {
      return;
    }
    await flushProgress();
    setSavingSubtask(true);
    const ok = await onAddSubtask(title);
    setSavingSubtask(false);
    if (ok) {
      setSubtaskTitle('');
    }
  }

  return (
    <article
      className={[
        'card',
        overdue ? 'card-overdue' : '',
        closing ? 'card-closing' : '',
        pull > 0 ? 'card-pulling' : '',
        unsaved !== null ? 'card-unsaved' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={pull > 0 ? { transform: `translateY(${pull}px)` } : undefined}
    >
      <div
        className={isRoutine ? 'card-head card-head-static' : 'card-head'}
        onPointerDown={startPull}
        onPointerMove={movePull}
        onPointerUp={endPull}
        onPointerCancel={endPull}
        title={isRoutine ? undefined : '按住往下拖可以换一条'}
      >
        <span className="badge">{SOURCE_LABEL[entry.source]}</span>
        {overdue && <span className="badge badge-overdue">已过期</span>}
        {task.dueDate !== null && task.dueDate !== undefined && (
          <span className="badge" title="截止日">
            截止 {task.dueDate.slice(5)}
            {task.dueTime !== null && task.dueTime !== undefined ? ` ${task.dueTime}` : ''}
          </span>
        )}
        {task.estimatedMinutes !== null && <span className="muted">约 {task.estimatedMinutes} 分钟</span>}
        {entry.recommendedSlot !== null &&
          (entry.source === 'routine' ? (
            <span className="muted">{entry.recommendedSlot.start}</span>
          ) : (
            <span className="muted">
              建议 {entry.recommendedSlot.start}–{entry.recommendedSlot.end}
            </span>
          ))}
        {entry.recommendedSlot === null && entry.slotIgnored && <span className="muted">不排时段</span>}
        {entry.recommendedSlot === null && entry.source === 'routine' && <span className="muted">今天之内</span>}
        {parent !== null && (
          <span className="muted">
            {parent.title} · 第 {stepIndex} 步
          </span>
        )}
        {!isRoutine && (
          <span className="pull-hint" aria-hidden="true">
            {pull >= QUICK_SWAP_DISTANCE ? '松手换一条' : '下拉换一条'}
          </span>
        )}
        <button
          type="button"
          className="card-more"
          aria-label="更多操作"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((current) => !current)}
        >
          …
        </button>
      </div>

      {!isRoutine && (
        <div className="progress-line">
          <span className="progress-line-label">今日进度</span>
          <span className="progress-line-value">{progress}%</span>
          <span className="progress-line-track">
            <span className="progress-line-fill" style={{ width: `${progress}%` }} />
          </span>
        </div>
      )}

      {unsaved !== null && (
        <div className="save-strip" role="alert">
          <span className="save-strip-text">{saveFailureMessage(unsaved.delta)}</span>
          <button
            type="button"
            className="save-strip-retry"
            onClick={() => {
              // 手动重试也是一次在途写入：完成/请求完成要先等它，别再读到上一次失败的 false。
              lastWrite.current = persist(progressRef.current, unsaved.delta, unsaved.previous).catch(() => false);
            }}
          >
            重试
          </button>
        </div>
      )}

      <h3 className="card-title">{task.title}</h3>

      {task.note !== '' && <p className="card-note">{task.note}</p>}

      {entry.aiReason !== '' && <p className="muted">AI：{entry.aiReason}</p>}

      {isRoutine && ack !== null && (
        <div className="ack-line">
          <span className={`ack-state ack-${ack.status}`}>
            {ack.status === 'confirmed'
              ? `已开始 ${hhmmOf(ack.confirmedAt)}`
              : ack.status === 'abandoned'
                ? '本次没开始（提醒 5 次没确认）'
                : `已提醒 ${ack.attempts}/5`}
          </span>
          {ack.status === 'pending' && onConfirmStart !== undefined && (
            <button type="button" className="btn btn-sm" onClick={onConfirmStart}>
              确认开始
            </button>
          )}
        </div>
      )}

      {!isRoutine && subtasks.length > 0 && <p className="muted">进度由子任务决定，勾选子任务即可</p>}

      {subtasks.length > 0 && (
        <ul className="subtasks">
          {subtasks.map((subtask) => (
            <li key={subtask.id}>
              <label>
                <input
                  type="checkbox"
                  checked={subtask.status === 'done' || subtask.status === 'archived'}
                  onChange={(event) => onToggleSubtask(subtask.id, event.target.checked)}
                />
                <span className={subtask.status === 'done' ? 'done' : undefined}>{subtask.title}</span>
              </label>
              {canRemoveSubtask(subtask) && (
                <button
                  type="button"
                  className="btn btn-sm subtask-undo"
                  onClick={() => onRemoveSubtask(subtask.id)}
                >
                  撤销
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!isRoutine && addingSubtask && (
        <div className="row">
          <input
            className="input"
            autoFocus
            value={subtaskTitle}
            placeholder="拆一个子任务"
            aria-label="子任务标题"
            onChange={(event) => setSubtaskTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                void submitSubtask();
              }
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={savingSubtask || subtaskTitle.trim() === ''}
            onClick={() => void submitSubtask()}
          >
            {savingSubtask ? '拆分中…' : '拆'}
          </button>
        </div>
      )}

      {adjusting && (
        <div className="row">
          <input
            className="input"
            value={draftStart}
            aria-label="开始时间"
            onChange={(event) => setDraftStart(event.target.value)}
          />
          <input
            className="input"
            value={draftEnd}
            aria-label="结束时间"
            onChange={(event) => setDraftEnd(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setAdjusting(false);
              onSetSlot({ start: draftStart, end: draftEnd });
            }}
          >
            保存时段
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setAdjusting(false);
              onSetSlot(null);
            }}
          >
            忽略
          </button>
          <button type="button" className="btn" onClick={() => setAdjusting(false)}>
            取消
          </button>
        </div>
      )}

      <div className="card-actions card-actions-primary">
        <button type="button" className="btn" onClick={openAdjust}>
          调整时段
        </button>
        {isRoutine ? (
          <button type="button" className="btn btn-primary" onClick={() => void finish()}>
            打卡
          </button>
        ) : (
          <>
            {subtasks.length === 0 && (
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={(event) => {
                    onHaptic('progress-down', event.currentTarget);
                    bumpProgress(-10);
                  }}
                >
                  −10
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={(event) => {
                    onHaptic('progress-up', event.currentTarget);
                    bumpProgress(10);
                  }}
                >
                  +10
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={closing || mode === 'blocked'}
              title={mode === 'blocked' ? blockedTitle : undefined}
              onClick={(event) => {
                onHaptic('complete', event.currentTarget);
                if (mode === 'confirm-fill') {
                  void requestComplete();
                } else {
                  void finish();
                }
              }}
            >
              完成
            </button>
          </>
        )}
      </div>

      {moreOpen && (
        <div className="card-actions card-actions-secondary">
          {task.url !== null && task.url !== undefined && task.url !== '' && (
            <a className="btn btn-sm" href={task.url} target="_blank" rel="noreferrer noopener">
              打开链接
            </a>
          )}
          {isRoutine ? (
            <button type="button" className="btn btn-sm" onClick={onSkip}>
              今天隐藏
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-sm" onClick={() => setAddingSubtask((current) => !current)}>
                {addingSubtask ? '收起拆分' : '拆子任务'}
              </button>
              <button type="button" className="btn btn-sm" onClick={onReplace}>
                换一条
              </button>
              <button type="button" className="btn btn-sm" onClick={onReturn}>
                放回库里
              </button>
            </>
          )}
        </div>
      )}
    </article>
  );
}
