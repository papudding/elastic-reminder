import type { ToastMessage } from '../app/toastQueue';

/**
 * live region 一直挂在 DOM 上，只在有消息时才长出胶囊：
 * `role="status"` 与文字同时插入时，读屏软件常不播报。
 */
export function Toast({ message }: { message: ToastMessage | null }) {
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {message !== null && (
        <div className="toast">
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
      )}
    </div>
  );
}
