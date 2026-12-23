interface RefreshButtonProps {
  busy: boolean;
  onRefresh: () => void;
}

/** 全站唯一的「刷新」按钮：文字不变，忙碌只加转圈与 aria 状态，不用原生 disabled 以免丢焦点。 */
export function RefreshButton({ busy, onRefresh }: RefreshButtonProps) {
  return (
    <button
      type="button"
      className="app-refresh"
      aria-busy={busy}
      aria-disabled={busy}
      onClick={() => {
        if (busy) {
          return;
        }
        onRefresh();
      }}
    >
      <span className="refresh-label">刷新</span>
      {busy && <span className="refresh-spinner" aria-hidden="true" />}
    </button>
  );
}
