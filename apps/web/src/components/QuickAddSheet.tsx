import { useEffect, useState, type FormEvent } from 'react';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';
import { collectTagStats } from '../app/tags';
import { draftToCreateTaskInput, emptyTaskDraft, type TaskDraft } from '../app/taskDraft';
import { useDialogA11y } from '../app/useDialogA11y';
import { TaskFormFields } from './TaskFormFields';

interface QuickAddSheetProps {
  open: boolean;
  onClose: () => void;
}

/** FR-92：底部悬浮按钮随时往总库丢新任务，不切页面。 */
export function QuickAddSheet({ open, onClose }: QuickAddSheetProps) {
  const container = useContainer();
  const { bump } = useRefresh();
  const [draft, setDraft] = useState<TaskDraft>(emptyTaskDraft);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const formRef = useDialogA11y<HTMLFormElement>(open, onClose);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    container.taskPool
      .listPool()
      .then((all) => {
        if (!cancelled) {
          setSuggestions(collectTagStats(all).map((stat) => stat.tag));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, container]);

  if (!open) {
    return null;
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    try {
      await container.taskPool.createTask(draftToCreateTaskInput(draft));
      setDraft(emptyTaskDraft());
      setError(null);
      bump();
      onClose();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="快速加任务">
      <form className="sheet" ref={formRef} tabIndex={-1} onSubmit={(event) => void submit(event)}>
        <h3>加到任务库</h3>
        <TaskFormFields
          value={draft}
          autoFocusTitle
          tagSuggestions={suggestions}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
        />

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
