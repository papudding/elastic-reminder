export type DrawPhase = 'candidates' | 'arrange' | 'suggest';

export const DRAW_PHASE_AT = { arrange: 800, suggest: 2500 } as const;

export function drawPhase(elapsedMs: number): DrawPhase {
  if (elapsedMs < DRAW_PHASE_AT.arrange) return 'candidates';
  if (elapsedMs < DRAW_PHASE_AT.suggest) return 'arrange';
  return 'suggest';
}
