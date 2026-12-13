import { useState } from 'react';

interface BusyBlockFormProps {
  onAdd: (block: { start: string; end: string; label: string }) => void;
}

/** 忙碌时段录入：时段一行、说明一行，和日程表单共用 .form-row 排版。 */
export function BusyBlockForm({ onAdd }: BusyBlockFormProps): React.JSX.Element {
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [label, setLabel] = useState('');

  return (
    <div className="form">
      <div className="form-row">
        <span className="form-label">时段</span>
        <div className="form-times">
          <input
            type="time"
            className="input input-time"
            aria-label="忙碌开始时间"
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
          <span className="muted">—</span>
          <input
            type="time"
            className="input input-time"
            aria-label="忙碌结束时间"
            value={end}
            onChange={(event) => setEnd(event.target.value)}
          />
        </div>
      </div>
      <div className="form-row">
        <span className="form-label">说明</span>
        <div className="form-inline">
          <input
            className="input"
            aria-label="忙碌时段说明"
            value={label}
            placeholder="例如 上午有会"
            onChange={(event) => setLabel(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              onAdd({ start, end, label: label.trim() });
              setLabel('');
            }}
          >
            添加
          </button>
        </div>
      </div>
    </div>
  );
}
