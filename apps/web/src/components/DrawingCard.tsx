import { drawPhase, type DrawPhase } from '../app/drawPhase';

const STEPS = [
  { key: 'candidates', label: '候选' },
  { key: 'arrange', label: '排布' },
  { key: 'suggest', label: '建议' },
] as const;

const PHASE_INDEX: Record<DrawPhase, number> = { candidates: 0, arrange: 1, suggest: 2 };

export function DrawingCard({ elapsedMs, onCancel }: { elapsedMs: number; onCancel: () => void }) {
  const phase = drawPhase(elapsedMs);
  const active = PHASE_INDEX[phase];
  const seconds = Math.min(15, Math.max(1, Math.round(elapsedMs / 1000)));

  return (
    <article className="card drawing-card">
      <div className="card-head card-head-static">
        <span className="tag tag-accent">抽取中</span>
        <span className="muted">AI 排序</span>
        <span className="drawing-eta">约 {seconds} 秒</span>
      </div>
      <p className="muted drawing-copy">正在看候选、今天剩下的空档，还有最近 7 天的完成情况。</p>
      <div className="drawing-steps">
        {STEPS.map((step, index) => (
          <span key={step.key} className={index <= active ? 'drawing-step is-on' : 'drawing-step'}>
            <span className="drawing-dot" />
            {step.label}
          </span>
        ))}
      </div>
      <div className="progress-line-track">
        <span className="progress-line-fill" style={{ width: `${Math.min(92, 18 + elapsedMs / 40)}%` }} />
      </div>
      <div className="skeleton-block skeleton-line" />
      <div className="card-actions card-actions-primary">
        <button type="button" className="btn" onClick={onCancel}>
          取消
        </button>
      </div>
    </article>
  );
}
