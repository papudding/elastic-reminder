import type { ToastMessage } from '../app/toastQueue';

export function Toast({ message }: { message: ToastMessage | null }) {
  if (message === null) {
    return null;
  }

  return (
    <div className="toast" role="status" aria-live="polite">
      <span className="toast-text">{message.text}</span>
      {message.actionLabel !== undefined && message.onAction !== undefined && (
        <>
          <span className="toast-divider" aria-hidden="true" />
          <button type="button" className="toast-action" onClick={message.onAction}>
            {message.actionLabel}
          </button>
        </>
      )}
    </div>
  );
}
