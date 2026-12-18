import { useState } from 'react';
import { TAG_MAX_COUNT, tagLabel } from '@elastic-reminder/domain';
import { addTag, removeTag } from '../app/tags';

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
}

/** 标签编辑器：回车 / 逗号 / 顿号添加，退格删最后一个，点建议直接加。 */
export function TagInput({ value, onChange, suggestions = [] }: TagInputProps) {
  const [text, setText] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  function commit(raw: string): void {
    const result = addTag(value, raw);
    setHint(result.error);
    if (result.error === null) {
      setText('');
    }
    if (result.tags.length !== value.length) {
      onChange(result.tags);
    }
  }

  const keyword = text.trim();
  const lowered = keyword.toLowerCase();
  const available = suggestions
    .filter((tag) => !value.some((item) => item.toLowerCase() === tag.toLowerCase()))
    .filter(
      (tag) =>
        keyword === '' ||
        tagLabel(tag).toLowerCase().includes(lowered) ||
        tag.toLowerCase().includes(lowered),
    )
    .slice(0, 8);

  return (
    <div className="tag-editor">
      <div className="tag-editor-row">
        {value.map((tag) => (
          <button
            key={tag}
            type="button"
            className="chip chip-on tag-chip"
            aria-label={`移除标签 ${tagLabel(tag)}`}
            onClick={() => {
              onChange(removeTag(value, tag));
              setHint(null);
            }}
          >
            #{tagLabel(tag)}
            <span aria-hidden="true">×</span>
          </button>
        ))}
        <input
          className="tag-input"
          value={text}
          aria-label="添加标签"
          placeholder={value.length === 0 ? '输入标签，回车添加' : '再加一个'}
          onChange={(event) => {
            setText(event.target.value);
            setHint(null);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            commit(text);
            setFocused(false);
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' ||
              event.key === ',' ||
              event.key === '，' ||
              event.key === '、'
            ) {
              event.preventDefault();
              commit(text);
              return;
            }
            if (event.key === 'Backspace' && text === '' && value.length > 0) {
              onChange(value.slice(0, -1));
              setHint(null);
            }
          }}
        />
      </div>
      {(hint !== null || value.length > TAG_MAX_COUNT) && (
        <p className="tag-hint">
          {hint ?? `当前有 ${value.length} 个标签，保存前请删到 ${TAG_MAX_COUNT} 个以内`}
        </p>
      )}
      {(focused || keyword !== '') &&
        value.length < TAG_MAX_COUNT &&
        available.length > 0 && (
          <div className="tag-suggestions" role="group" aria-label="已有标签">
            {available.map((tag) => (
              <button
                key={tag}
                type="button"
                className="chip chip-sm"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange([...value, tag]);
                  setText('');
                  setHint(null);
                }}
              >
                #{tagLabel(tag)}
              </button>
            ))}
          </div>
        )}
    </div>
  );
}
