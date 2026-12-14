import { useState } from 'react';
import { ProgressRing } from './ProgressRing';
import type { Task, TaskWeight } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { localDate } from '../app/format';
import { ConfirmDialog } from './ConfirmDialog';

interface PoolTaskCardProps {
  task: Task;
  subtasks: Task[];
  onChanged: () => void;
  /** 归档视图只读：不给编辑、拆分、删除等动作。 */
  readOnly?: boolean;
}

const WEIGHT_LABEL: Record<TaskWeight, string> = { light: '轻量', medium: '中等', heavy: '硬骨头' };

/** 任务库徽标的含义：'today' 表示已经在今天的清单里，所以不会再显示「放进今日」。 */
const STATUS_HINT: Record<Task['status'], string> = {
  pool: '在库里，等着被抽到',
  today: '已经在今天的清单里',
  archived: '做完了，已归档',
  done: '做完了',
  frozen: '太久没动，被冷冻了',
};

const TAG_OPTIONS = [
  { key: 'work', label: '工作' },
  { key: 'personal', label: '个人' },
];

export function PoolTaskCard({ task, subtasks, onChanged, readOnly = false }: PoolTaskCardProps) {
  const container = useContainer();
  const [expanded, setExpanded] = useState(false);
  // 子任务默认收起：有子任务的卡片本来就很长。
  const [showSubtasks, setShowSubtasks] = useState(false);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [draftWeight, setDraftWeight] = useState<TaskWeight>(task.weight);
  const [draftTags, setDraftTags] = useState<string[]>(task.tags);
  const [draftEstimate, setDraftEstimate] = useState(task.estimatedMinutes?.toString() ?? '');
  const [draftNote, setDraftNote] = useState(task.note);
  const [draftUrl, setDraftUrl] = useState(task.url ?? '');
  const [draftDueDate, setDraftDueDate] = useState(task.dueDate ?? '');
  const [draftDueTime, setDraftDueTime] = useState(task.dueTime ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
      setError(null);
      onChanged();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  function startEditing(): void {
    setDraftTitle(task.title);
    setDraftWeight(task.weight);
    setDraftTags(task.tags);
    setDraftEstimate(task.estimatedMinutes?.toString() ?? '');
    setDraftNote(task.note);
    setDraftUrl(task.url ?? '');
    setDraftDueDate(task.dueDate ?? '');
    setDraftDueTime(task.dueTime ?? '');
    setEditing(true);
  }

  function toggleTag(tag: string): void {
    setDraftTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]));
  }

  const today = localDate();

  return (
    <article className="card">
      <div className="card-head">
        <span className="badge" title={STATUS_HINT[task.status]}>
          {task.status === 'archived'
            ? '已归档'
            : task.status === 'frozen'
              ? '冷冻'
              : task.status === 'today'
                ? '今日清单'
                : '在库'}
        </span>
        <span className="muted">{WEIGHT_LABEL[task.weight]}</span>
        {task.estimatedMinutes !== null && <span className="muted">约 {task.estimatedMinutes} 分钟</span>}
        {task.dueDate ? (
          <span className={task.dueDate < today ? 'muted due-overdue' : 'muted'} title="约期当天才进清单">
            截止 {task.dueDate.slice(5)}
            {task.dueTime ? ` ${task.dueTime}` : ''}
            {task.dueDate < today ? '（已过）' : ''}
          </span>
        ) : null}
        {task.tags.map((tag) => (
          <span key={tag} className="muted">
            #{tag === 'work' ? '工作' : tag === 'personal' ? '个人' : tag}
          </span>
        ))}
        {task.archivedAt !== null ? (
          <span className="muted">完成于 {task.archivedAt.slice(0, 10)}</span>
        ) : (
          <span className="muted">触动于 {task.lastTouchedAt.slice(0, 10)}</span>
        )}
        <ProgressRing value={task.progress} />
        {task.lastRejectedAt !== null && localDate(new Date(task.lastRejectedAt)) === localDate() && (
          <span className="muted">今天换掉过</span>
        )}
      </div>

      {editing ? (
        <>
          <input
            className="input"
            value={draftTitle}
            aria-label="任务标题"
            onChange={(event) => setDraftTitle(event.target.value)}
          />
          <div className="row">
            {TAG_OPTIONS.map((tag) => (
              <button
                key={tag.key}
                type="button"
                className={draftTags.includes(tag.key) ? 'chip chip-on' : 'chip'}
                onClick={() => toggleTag(tag.key)}
              >
                {tag.label}
              </button>
            ))}
            <select
              className="input"
              value={draftWeight}
              aria-label="轻重"
              onChange={(event) => setDraftWeight(event.target.value as TaskWeight)}
            >
              <option value="light">轻量</option>
              <option value="medium">中等</option>
              <option value="heavy">硬骨头</option>
            </select>
          </div>
          <label className="field">
            <span>备注</span>
            <input
              className="input"
              value={draftNote}
              aria-label="任务备注"
              placeholder="可选"
              onChange={(event) => setDraftNote(event.target.value)}
            />
          </label>
          <label className="field">
            <span>链接</span>
            <input
              className="input"
              type="url"
              value={draftUrl}
              aria-label="任务链接"
              placeholder="https://"
              onChange={(event) => setDraftUrl(event.target.value)}
            />
          </label>
          <label className="field">
            <span>截止日（可不填：那天才进清单，规划时优先排）</span>
            <div className="row">
              <input
                className="input"
                type="date"
                aria-label="约期日期"
                value={draftDueDate}
                onChange={(event) => setDraftDueDate(event.target.value)}
              />
              <input
                className="input input-time"
                type="time"
                aria-label="约期时间"
                value={draftDueTime}
                disabled={draftDueDate === ''}
                onChange={(event) => setDraftDueTime(event.target.value)}
              />
            </div>
          </label>
          <label className="field">
            <span>预估分钟（可不填）</span>
            <input
              className="input"
              type="number"
              min={1}
              value={draftEstimate}
              placeholder="例如 30"
              onChange={(event) => setDraftEstimate(event.target.value)}
            />
          </label>
        </>
      ) : (
        <h3 className="card-title">{task.title}</h3>
      )}

      {task.note !== '' && <p className="card-note">{task.note}</p>}

      {subtasks.length > 0 && (
        <button
          type="button"
          className="subtasks-toggle"
          onClick={() => setShowSubtasks((current) => !current)}
          aria-expanded={showSubtasks}
        >
          <span className={`caret${showSubtasks ? ' caret-open' : ''}`} aria-hidden="true">
            ›
          </span>
          子任务 {subtasks.length}
        </button>
      )}

      {subtasks.length > 0 && showSubtasks && (
        <ul className="subtasks">
          {subtasks.map((subtask) => {
            // 只给「还没动过」的子任务留撤销口子：动过的删掉会丢进度。
            const canUndo =
              !readOnly && subtask.status === 'pool' && subtask.progress === 0;
            return (
              <li key={subtask.id}>
                <label>
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={subtask.status === 'done' || subtask.status === 'archived'}
                    onChange={(event) =>
                      void run(() => container.taskPool.toggleSubtask(subtask.id, event.target.checked))
                    }
                  />
                  <span className={subtask.status === 'done' ? 'done' : undefined}>{subtask.title}</span>
                </label>
                {canUndo && (
                  <button
                    type="button"
                    className="btn btn-sm subtask-undo"
                    onClick={() => void run(() => container.taskPool.removeSubtask(subtask.id))}
                  >
                    撤销
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {expanded && (
        <div className="row">
          <input
            className="input"
            value={subtaskTitle}
            placeholder="拆一个子任务"
            onChange={(event) => setSubtaskTitle(event.target.value)}
          />
          <button
            type="button"
            className="btn"
            onClick={() =>
              void run(async () => {
                await container.taskPool.addSubtask(task.id, { title: subtaskTitle, kind: task.kind });
                setSubtaskTitle('');
              })
            }
          >
            拆
          </button>
        </div>
      )}

      {error !== null && <p className="notice notice-error">{error}</p>}

      {task.status === 'archived' ? (
        <div className="card-actions">
          <button
            type="button"
            className="btn"
            onClick={() => void run(() => container.taskPool.restoreTask(task.id))}
          >
            放回库里
          </button>
        </div>
      ) : (
        !readOnly && (
          <div className="card-actions">
          {editing ? (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  void run(async () => {
                    await container.taskPool.updateTask(task.id, {
                      title: draftTitle,
                      weight: draftWeight,
                      tags: draftTags,
                      estimatedMinutes: draftEstimate.trim() === '' ? null : Number(draftEstimate),
                      note: draftNote,
                      url: draftUrl.trim() === '' ? null : draftUrl.trim(),
                      dueDate: draftDueDate === '' ? null : draftDueDate,
                      dueTime: draftDueDate !== '' && draftDueTime !== '' ? draftDueTime : null,
                    });
                    setEditing(false);
                  })
                }
              >
                保存
              </button>
              <button type="button" className="btn" onClick={() => setEditing(false)}>
                取消
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={startEditing}>
                编辑
              </button>
              {task.url !== null && task.url !== undefined && task.url !== '' && (
                <a className="btn" href={task.url} target="_blank" rel="noreferrer noopener">
                  打开链接
                </a>
              )}
              <button type="button" className="btn" onClick={() => setExpanded((current) => !current)}>
                {expanded ? '收起' : '拆子任务'}
              </button>
              {task.status === 'frozen' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void run(() => container.stale.unfreeze(task.id))}
                >
                  解冻
                </button>
              )}
              {task.status === 'pool' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void run(() => container.draw.drawSpecific(localDate(), task.id))}
                >
                  放进今日
                </button>
              )}
              {task.status === 'pool' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void run(() => container.taskPool.archiveTask(task.id))}
                >
                  归档
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
                删除
              </button>
            </>
          )}
          </div>
        )
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="删除任务"
        message={`确定删除「${task.title}」？子任务会一起删除，无法撤销。`}
        confirmLabel="删除"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void run(() => container.taskPool.deleteTask(task.id));
        }}
      />
    </article>
  );
}
