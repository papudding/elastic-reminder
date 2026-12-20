import { useDialogA11y } from '../app/useDialogA11y';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  details?: string[];
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** FR-25 / FR-112：删除、清空进度等破坏性动作的二次确认。 */
export function ConfirmDialog({
  open,
  title,
  message,
  details,
  confirmLabel = '确认',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(open, onCancel);

  if (!open) {
    return null;
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="dialog" ref={dialogRef} tabIndex={-1}>
        <h3>{title}</h3>
        <p>{message}</p>
        {details !== undefined && details.length > 0 && (
          <ul className="dialog-details">
            {details.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
