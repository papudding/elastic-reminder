import type { Task, TodayItem } from '@elastic-reminder/domain';

const SOURCE_LABEL: Record<TodayItem['entry']['source'], string> = {
  routine: '固定项',
  draw: '今日抽取',
  manual: '手动加入',
};

interface TodayCardProps {
  item: TodayItem;
  subtasks: Task[];
  onComplete: () => void;
  onReturn: () => void;
  onReplace: () => void;
  onProgress: (value: number) => void;
  onToggleSubtask: (subtaskId: string, done: boolean) => void;
  onSkip: () => void;
}

/** FR-90 / FR-91：打开即可操作的单列卡片。 */
export function TodayCard({
  item,
  subtasks,
  onComplete,
  onReturn,
  onReplace,
  onProgress,
  onToggleSubtask,
  onSkip,
}: TodayCardProps) {
  const { task, parent, stepIndex, entry } = item;
  const isRoutine = entry.source === 'routine';

  return (
    <article className="card">
      <div className="card-head">
        <span className="badge">{SOURCE_LABEL[entry.source]}</span>
        {task.estimatedMinutes !== null && <span className="muted">约 {task.estimatedMinutes} 分钟</span>}
        {parent !== null && (
          <span className="muted">
            {parent.title} · 第 {stepIndex} 步
          </span>
        )}
      </div>

      <h3 className="card-title">{task.title}</h3>

      {!isRoutine && (
        <div className="progress">
          <div className="progress-bar" style={{ width: `${task.progress}%` }} />
          <span className="progress-value">{task.progress}%</span>
        </div>
      )}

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
            </li>
          ))}
        </ul>
      )}

      <div className="card-actions">
        {isRoutine ? (
          <>
            <button type="button" className="btn btn-primary" onClick={onComplete}>
              打卡
            </button>
            <button type="button" className="btn" onClick={onSkip}>
              今天隐藏
            </button>
          </>
        ) : (
          <>
            {subtasks.length === 0 && (
              <>
                <button type="button" className="btn" onClick={() => onProgress(task.progress - 10)}>
                  −10
                </button>
                <button type="button" className="btn" onClick={() => onProgress(task.progress + 10)}>
                  +10
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={task.progress < 100}
              title={task.progress < 100 ? '进度做满后才能完成' : undefined}
              onClick={onComplete}
            >
              完成
            </button>
            <button type="button" className="btn" onClick={onReplace}>
              换一条
            </button>
            <button type="button" className="btn" onClick={onReturn}>
              放回库里
            </button>
          </>
        )}
      </div>
    </article>
  );
}
