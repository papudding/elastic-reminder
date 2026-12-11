/** FR-92：底部悬浮按钮随时往总库丢新任务，不切页面。数据层接入后启用。 */
export function QuickAddFab() {
  return (
    <button type="button" className="fab" disabled aria-label="快速加任务" title="待接入数据层">
      +
    </button>
  );
}
