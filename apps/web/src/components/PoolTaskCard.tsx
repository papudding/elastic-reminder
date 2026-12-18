import { useState } from 'react';
import { tagLabel, toUserMessage, type Task, type TaskWeight } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { localDate } from '../app/format';
import { canRemoveSubtask } from '../app/tasks';
import { draftToUpdateTaskInput, taskToDraft, type TaskDraft } from '../app/taskDraft';
import { ConfirmDialog } from './ConfirmDialog';
import { TaskFormFields } from './TaskFormFields';

interface PoolTaskCardProps {
  task: Task;
  subtasks: Task[];
  onChanged: () => void;
  /** 归档视图只读：不给编辑、拆分、删除等动作。 */
  readOnly?: boolean;
  tagSuggestions?: string[];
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

export function PoolTaskCard({
  task,
  subtasks,
  onChanged,
  readOnly = false,
  tagSuggestions = [],
}: PoolTaskCardProps) {
  const container = useContainer();
  const [expanded, setExpanded] = useState(false);
  // 子任务默认收起：有子任务的卡片本来就很长。
  const [showSubtasks, setShowSubtasks] = useState(false);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TaskDraft>(() => taskToDraft(task));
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
    setDraft(taskToDraft(task));
    setEditing(true);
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
            #{tagLabel(tag)}
          </span>
        ))}
        {task.archivedAt !== null ? (
          <span className="muted">完成于 {task.archivedAt.slice(0, 10)}</span>
        ) : (
          <span className="muted">触动于 {task.lastTouchedAt.slice(0, 10)}</span>
        )}
        <div className="progress-line">
          <span className="progress-line-label">进度</span>
          <span className="progress-line-value">{task.progress}%</span>
          <span className="progress-line-track">
            <span className="progress-line-fill" style={{ width: `${task.progress}%` }} />
          </span>
        </div>
        {task.lastRejectedAt !== null && localDate(new Date(task.lastRejectedAt)) === localDate() && (
          <span className="muted">今天换掉过</span>
        )}
      </div>

      {editing ? (
        <TaskFormFields
          value={draft}
          tagSuggestions={tagSuggestions}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
        />
      ) : (
        <h3 className="card-title">{task.title}</h3>
      )}

      {!editing && task.note !== '' && <p className="card-note">{task.note}</p>}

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
            const canUndo = !readOnly && canRemoveSubtask(subtask);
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
                    await container.taskPool.updateTask(task.id, draftToUpdateTaskInput(draft));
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
