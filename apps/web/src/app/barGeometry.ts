export function barHeight(value: number, max: number, maxHeight = 96, minHeight = 6): number {
  if (max <= 0) {
    return minHeight;
  }
  const ratio = Math.max(0, Math.min(1, value / max));
  return Math.round(minHeight + ratio * (maxHeight - minHeight));
}
