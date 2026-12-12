import type { BusyBlock, TimeSlot } from '@elastic-reminder/domain';

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export const overlaps = (a: TimeSlot, b: TimeSlot): boolean =>
  toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);

export interface SlotHolder {
  id: string;
  slot: TimeSlot | null;
}

/** 与忙碌时段、或与其它条目（含另一个约期）有交集就算冲突。 */
export function conflictIds(items: SlotHolder[], busyBlocks: BusyBlock[]): Set<string> {
  const busy = busyBlocks.map((block) => ({ start: block.start, end: block.end }));
  const result = new Set<string>();
  const active = items.filter((item): item is SlotHolder & { slot: TimeSlot } => item.slot !== null);
  for (const item of active) {
    if (busy.some((block) => overlaps(item.slot, block))) {
      result.add(item.id);
      continue;
    }
    if (active.some((other) => other.id !== item.id && overlaps(item.slot, other.slot))) {
      result.add(item.id);
    }
  }
  return result;
}

/** 当天第一个放得下 duration 分钟、且不与任何已占时段相交的空档起点。 */
export function nextFreeStart(
  duration: number,
  avoid: TimeSlot[],
  range: TimeSlot = { start: '07:00', end: '22:00' },
): string | null {
  const busy = [...avoid].sort((a, b) => toMin(a.start) - toMin(b.start));
  let cursor = toMin(range.start);
  const end = toMin(range.end);
  for (const block of busy) {
    const start = toMin(block.start);
    if (start - cursor >= duration) break;
    cursor = Math.max(cursor, toMin(block.end));
  }
  if (end - cursor < duration) return null;
  const hh = String(Math.floor(cursor / 60)).padStart(2, '0');
  const mm = String(cursor % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}
