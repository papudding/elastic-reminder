import { useState, type FormEvent } from 'react';
import type { TaskWeight } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';

const TAGS = [
  { key: 'work', label: '工作' },
  { key: 'personal', label: '个人' },
];

interface QuickAddSheetProps {
  open: boolean;
  onClose: () => void;
}

/** FR-92：底部悬浮按钮随时往总库丢新任务，不切页面。 */
export function QuickAddSheet({ open, onClose }: QuickAddSheetProps) {
  const container = useContainer();
  const { bump } = useRefresh();
  const [title, setTitle] = useState('');
  const [weight, setWeight] = useState<TaskWeight>('medium');
  const [tags, setTags] = useState<string[]>([]);
  const [estimate, setEstimate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  function toggleTag(tag: string): void {
    setTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]));
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    try {
      await container.taskPool.createTask({
        title,
        kind: 'flexible',
        weight,
        tags,
        estimatedMinutes: estimate.trim() === '' ? null : Number(estimate),
        dueDate: dueDate === '' ? null : dueDate,
        dueTime: dueDate !== '' && dueTime !== '' ? dueTime : null,
      });
      setTitle('');
      setTags([]);
      setWeight('medium');
      setEstimate('');
      setDueDate('');
      setDueTime('');
      setError(null);
      bump();
      onClose();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="快速加任务">
      <form className="sheet" onSubmit={(event) => void submit(event)}>
        <h3>加到任务库</h3>
        <input
          className="input"
          value={title}
          placeholder="想做什么？"
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />

        <div className="row">
          {TAGS.map((tag) => (
            <button
              key={tag.key}
              type="button"
              className={tags.includes(tag.key) ? 'chip chip-on' : 'chip'}
              onClick={() => toggleTag(tag.key)}
            >
              {tag.label}
            </button>
          ))}
        </div>

        <label className="field">
          <span>轻重</span>
          <select
            className="input"
            value={weight}
            onChange={(event) => setWeight(event.target.value as TaskWeight)}
          >
            <option value="light">轻量</option>
            <option value="medium">中等</option>
            <option value="heavy">硬骨头</option>
          </select>
        </label>

        <label className="field">
          <span>预估分钟（可不填，碎片时间抽取会参考）</span>
          <input
            className="input"
            type="number"
            min={1}
            value={estimate}
            placeholder="例如 30"
            onChange={(event) => setEstimate(event.target.value)}
          />
        </label>

        <label className="field">
          <span>截止日（可不填：那天强制进清单，之前不抽、规划时优先排）</span>
          <div className="row">
            <input
              className="input"
              type="date"
              aria-label="约期日期"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
            <input
              className="input input-time"
              type="time"
              aria-label="约期时间"
              value={dueTime}
              disabled={dueDate === ''}
              onChange={(event) => setDueTime(event.target.value)}
            />
          </div>
        </label>

        {error !== null && <p className="notice notice-error">{error}</p>}

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            加进库
          </button>
        </div>
      </form>
    </div>
  );
}
