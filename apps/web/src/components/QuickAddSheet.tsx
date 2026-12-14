import { useState, type FormEvent } from 'react';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';
import { draftToCreateTaskInput, emptyTaskDraft, type TaskDraft } from '../app/taskDraft';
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
      <form className="sheet" onSubmit={(event) => void submit(event)}>
        <h3>加到任务库</h3>
        <TaskFormFields
          value={draft}
          autoFocusTitle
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
