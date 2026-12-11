import { DomainError } from '../errors.js';
import type { BusyBlock, TimeSlot } from '../model/index.js';

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function toMinutes(hhmm: string): number {
  const match = HHMM_PATTERN.exec(hhmm);
  if (match === null) {
    throw new DomainError(`时间需为 HH:mm 格式：${hhmm}`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function toSlot(block: { start: string; end: string }): TimeSlot {
  return { start: block.start, end: block.end };
}

function overlaps(a: TimeSlot, b: TimeSlot): boolean {
  return toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
}

/** FR-41：推荐时段落在忙碌时段内即视为不可用。 */
export function isSlotFree(slot: TimeSlot, busyBlocks: BusyBlock[]): boolean {
  return busyBlocks.every((block) => !overlaps(slot, toSlot(block)));
}

/** FR-42：从一段范围内扣掉忙碌时段，得到可放任务的空闲缝隙。 */
export function freeWindows(range: TimeSlot, busyBlocks: BusyBlock[]): TimeSlot[] {
  const rangeStart = toMinutes(range.start);
  const rangeEnd = toMinutes(range.end);
  const blocked = busyBlocks
    .map(toSlot)
    .map((slot) => ({ start: toMinutes(slot.start), end: toMinutes(slot.end) }))
    .filter((slot) => slot.start < rangeEnd && rangeStart < slot.end)
    .sort((a, b) => a.start - b.start);

  const windows: TimeSlot[] = [];
  let cursor = rangeStart;
  for (const block of blocked) {
    const start = Math.max(block.start, rangeStart);
    if (start > cursor) {
      windows.push({ start: formatMinutes(cursor), end: formatMinutes(start) });
    }
    cursor = Math.max(cursor, Math.min(block.end, rangeEnd));
  }
  if (cursor < rangeEnd) {
    windows.push({ start: formatMinutes(cursor), end: formatMinutes(rangeEnd) });
  }
  return windows;
}

export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
