import type { TaskWeight } from '@elastic-reminder/domain';
import type { TaskDraft } from '../app/taskDraft';

const TAGS = [
  { key: 'work', label: '工作' },
  { key: 'personal', label: '个人' },
];

interface TaskFormFieldsProps {
  value: TaskDraft;
  onChange: (patch: Partial<TaskDraft>) => void;
  autoFocusTitle?: boolean;
}

/** 新增与编辑共用同一套字段：任务库内联、快速加任务、卡片编辑都渲染这里。 */
export function TaskFormFields({ value, onChange, autoFocusTitle = false }: TaskFormFieldsProps) {
  function toggleTag(tag: string): void {
    onChange({
      tags: value.tags.includes(tag)
        ? value.tags.filter((item) => item !== tag)
        : [...value.tags, tag],
    });
  }

  return (
    <>
      <input
        className="input"
        value={value.title}
        aria-label="任务标题"
        placeholder="想做什么？"
        autoFocus={autoFocusTitle}
        onChange={(event) => onChange({ title: event.target.value })}
      />

      <div className="row">
        {TAGS.map((tag) => (
          <button
            key={tag.key}
            type="button"
            className={value.tags.includes(tag.key) ? 'chip chip-on' : 'chip'}
            onClick={() => toggleTag(tag.key)}
          >
            {tag.label}
          </button>
        ))}
        <select
          className="input"
          value={value.weight}
          aria-label="轻重"
          onChange={(event) => onChange({ weight: event.target.value as TaskWeight })}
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
          value={value.note}
          aria-label="任务备注"
          placeholder="可选"
          onChange={(event) => onChange({ note: event.target.value })}
        />
      </label>

      <label className="field">
        <span>链接</span>
        <input
          className="input"
          type="url"
          value={value.url}
          aria-label="任务链接"
          placeholder="https://"
          onChange={(event) => onChange({ url: event.target.value })}
        />
      </label>

      <label className="field">
        <span>截止日（可不填：那天才进清单，规划时优先排）</span>
        <div className="row">
          <input
            className="input"
            type="date"
            aria-label="约期日期"
            value={value.dueDate}
            onChange={(event) => onChange({ dueDate: event.target.value })}
          />
          <input
            className="input input-time"
            type="time"
            aria-label="约期时间"
            value={value.dueTime}
            disabled={value.dueDate === ''}
            onChange={(event) => onChange({ dueTime: event.target.value })}
          />
        </div>
      </label>

      <label className="field">
        <span>预估分钟（可不填）</span>
        <input
          className="input"
          type="number"
          min={1}
          value={value.estimate}
          placeholder="例如 30"
          onChange={(event) => onChange({ estimate: event.target.value })}
        />
      </label>
    </>
  );
}
