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

const DEFAULT_RANGE: TimeSlot = { start: '07:00', end: '22:00' };

export interface FreeStartOptions {
  /** 一天里能挪进去的窗口，默认 07:00–22:00。 */
  range?: TimeSlot;
  /** 不能早于的时刻（HH:mm）；今天点「挪到空闲」时传当前时间，避免挪到已经过去的时间。 */
  from?: string;
}

/** 当天第一个放得下 duration 分钟、且不与任何已占时段相交的空档起点。 */
export function nextFreeStart(
  duration: number,
  avoid: TimeSlot[],
  options: FreeStartOptions = {},
): string | null {
  const range = options.range ?? DEFAULT_RANGE;
  const busy = [...avoid].sort((a, b) => toMin(a.start) - toMin(b.start));
  let cursor = toMin(range.start);
  const end = toMin(range.end);
  if (options.from !== undefined) {
    // 已经过去的时间不能再排：起点夹到当前分钟。
    cursor = Math.max(cursor, toMin(options.from));
  }
  for (const block of busy) {
    const start = toMin(block.start);
    const blockEnd = toMin(block.end);
    if (blockEnd <= cursor) {
      // 整段都已经过去了，不挡路。
      continue;
    }
    if (start - cursor >= duration) break;
    cursor = Math.max(cursor, blockEnd);
  }
  if (end - cursor < duration) return null;
  const hh = String(Math.floor(cursor / 60)).padStart(2, '0');
  const mm = String(cursor % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}
