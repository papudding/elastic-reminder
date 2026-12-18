export function ErrorPanel({
  message,
  onRetry,
  title = '连不上服务端',
}: {
  message: string;
  onRetry: () => void;
  title?: string;
}) {
  return (
    <div className="error-panel" role="alert">
      <div className="error-panel-head">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none">
          <path
            d="M6.5 17.2a4.1 4.1 0 0 1 .5-8.1 5.3 5.3 0 0 1 10.1-1.2 3.7 3.7 0 0 1 .6 9.3"
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path d="M3.6 20.6l16.8-17" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className="error-panel-title">{title}</span>
      </div>
      <p className="error-panel-copy">{message}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        重试
      </button>
    </div>
  );
}
