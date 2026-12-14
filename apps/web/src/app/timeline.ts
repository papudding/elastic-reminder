import type { BusyBlock, TimeSlot } from '@elastic-reminder/domain';

/** 今日时间线上的一条（固定项和抽取任务都在里面）。 */
export interface TimelineEntry {
  id: string;
  title: string;
  slot: TimeSlot | null;
  tone: 'routine' | 'task';
  /** 固定项是「时间点」不是「时间段」：只画一个点，不铺半小时的块。 */
  point?: boolean;
}

export interface TimelineBlock {
  id: string;
  kind: 'entry' | 'busy';
  title: string;
  /** 日程备注，今日时间线里一起显示。 */
  note?: string;
  start: string;
  end: string;
  /** 距时间线顶部的像素。 */
  top: number;
  height: number;
  /** 重叠时占第几条道，从 0 开始。 */
  lane: number;
  /** 这一簇重叠块共几条道；宽度 = 100% / lanes。 */
  lanes: number;
  tone: 'routine' | 'task' | 'busy';
  /** 时间点块：高度固定，宽度按标签自适应。 */
  point?: boolean;
}

export interface TimelineHour {
  minute: number;
  label: string;
  top: number;
}

export interface TimelineLayout {
  startMinute: number;
  endMinute: number;
  hourHeight: number;
  totalHeight: number;
  hours: TimelineHour[];
  blocks: TimelineBlock[];
  /** 没有时段的条目：时间线放不下，交给调用方另行展示。 */
  unscheduled: TimelineEntry[];
  /** 当前时刻的位置；不在窗口里时为 null。 */
  nowTop: number | null;
}

export interface TimelineOptions {
  /** 当前时刻，HH:mm；不传就不画时刻线。 */
  now?: string;
  hourHeight?: number;
  /** 时间线默认聚焦时，窗口要盖住当前时刻前后多少小时。 */
  focusHours?: number;
}

/** 没排满时的默认窗口：早上从 7 点看起，晚上收在 18 点，避免大片空白。 */
const DEFAULT_START_MINUTE = 7 * 60;
const DEFAULT_END_MINUTE = 18 * 60;
const DEFAULT_HOUR_HEIGHT = 56;
/** 太短的任务也要点得到。 */
const MIN_BLOCK_HEIGHT = 26;
/** 时段本身不合法时按这个长度兜底。 */
const FALLBACK_MINUTES = 15;

export function toMinutes(value: string): number {
  const [hour = '0', minute = '0'] = value.split(':');
  return Number(hour) * 60 + Number(minute);
}

export function formatMinutes(total: number): string {
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

interface Positioned {
  startMinute: number;
  endMinute: number;
}

function normalize(slot: TimeSlot): Positioned {
  const startMinute = toMinutes(slot.start);
  const rawEnd = toMinutes(slot.end);
  const endMinute = rawEnd > startMinute ? rawEnd : startMinute + FALLBACK_MINUTES;
  return { startMinute, endMinute };
}

function fitWindow(
  entries: readonly TimelineEntry[],
  busy: readonly BusyBlock[],
  nowMinute: number | null,
  focusHours: number | null,
): { startMinute: number; endMinute: number } {
  let startMinute = DEFAULT_START_MINUTE;
  let endMinute = DEFAULT_END_MINUTE;
  const ranges: Positioned[] = [
    ...entries.flatMap((entry) => (entry.slot === null ? [] : [normalize(entry.slot)])),
    ...busy.flatMap((block) => [normalize({ start: block.start, end: block.end })]),
  ];
  for (const range of ranges) {
    startMinute = Math.min(startMinute, Math.floor(range.startMinute / 60) * 60);
    endMinute = Math.max(endMinute, Math.ceil(range.endMinute / 60) * 60);
  }
  // 时刻线也得落在窗口里，不然「现在」看不见。
  if (nowMinute !== null) {
    const focusStart = focusHours === null ? nowMinute : nowMinute - focusHours * 60;
    const focusEnd = focusHours === null ? nowMinute : nowMinute + focusHours * 60;
    startMinute = Math.min(startMinute, Math.floor(focusStart / 60) * 60);
    endMinute = Math.max(endMinute, Math.ceil(focusEnd / 60) * 60);
  }
  return {
    startMinute: Math.max(0, Math.min(startMinute, DEFAULT_START_MINUTE)),
    endMinute: Math.min(24 * 60, Math.max(endMinute, DEFAULT_END_MINUTE)),
  };
}

/** 同一段时间里重叠的块并排铺，最多按实际重叠条数分道。 */
function assignLanes(blocks: { startMinute: number; endMinute: number }[]): { lane: number; lanes: number }[] {
  const result: { lane: number; lanes: number }[] = blocks.map(() => ({ lane: 0, lanes: 1 }));
  let cluster: number[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;

  const closeCluster = (): void => {
    for (const index of cluster) {
      result[index] = { lane: result[index]?.lane ?? 0, lanes: laneEnds.length };
    }
    cluster = [];
    laneEnds = [];
  };

  blocks.forEach((block, index) => {
    if (block.startMinute >= clusterEnd) {
      closeCluster();
    }
    let lane = laneEnds.findIndex((end) => end <= block.startMinute);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(block.endMinute);
    } else {
      laneEnds[lane] = block.endMinute;
    }
    result[index] = { lane, lanes: laneEnds.length };
    cluster.push(index);
    clusterEnd = Math.max(clusterEnd, block.endMinute);
  });
  closeCluster();
  return result;
}

export function buildTimeline(
  entries: readonly TimelineEntry[],
  busy: readonly BusyBlock[] = [],
  options: TimelineOptions = {},
): TimelineLayout {
  const hourHeight = options.hourHeight ?? DEFAULT_HOUR_HEIGHT;
  const nowMinute = options.now === undefined ? null : toMinutes(options.now);
  const { startMinute, endMinute } = fitWindow(entries, busy, nowMinute, options.focusHours ?? null);
  const span = endMinute - startMinute;
  const position = (minute: number): number => ((minute - startMinute) / 60) * hourHeight;
  const heightOf = (range: Positioned): number =>
    Math.max(MIN_BLOCK_HEIGHT, position(range.endMinute) - position(range.startMinute) - 2);

  const hours: TimelineHour[] = [];
  for (let minute = startMinute; minute <= endMinute; minute += 60) {
    hours.push({ minute, label: formatMinutes(minute), top: position(minute) });
  }

  const busyBlocks: TimelineBlock[] = busy.map((block) => {
    const range = normalize({ start: block.start, end: block.end });
    return {
      id: block.id,
      kind: 'busy',
      title: block.label,
      note: block.note,
      start: formatMinutes(range.startMinute),
      end: formatMinutes(range.endMinute),
      top: position(range.startMinute),
      height: heightOf(range),
      lane: 0,
      lanes: 1,
      tone: 'busy',
    };
  });

  const scheduled = entries
    .filter((entry): entry is TimelineEntry & { slot: TimeSlot } => entry.slot !== null)
    .map((entry) => ({ entry, range: normalize(entry.slot) }))
    .sort((a, b) => a.range.startMinute - b.range.startMinute || b.range.endMinute - a.range.endMinute);

  // 时间点不参与分道，叠着就叠着，像日历里的一条待办。
  const ranged = scheduled.filter((item) => item.entry.point !== true);
  const lanes = assignLanes(ranged.map((item) => item.range));
  const laneOf = new Map(ranged.map((item, index) => [item.entry.id, lanes[index] ?? { lane: 0, lanes: 1 }]));
  const entryBlocks: TimelineBlock[] = scheduled.map((item) => {
    const point = item.entry.point === true;
    const lane = laneOf.get(item.entry.id) ?? { lane: 0, lanes: 1 };
    return {
      id: item.entry.id,
      kind: 'entry' as const,
      title: item.entry.title,
      start: formatMinutes(item.range.startMinute),
      end: formatMinutes(item.range.endMinute),
      top: position(item.range.startMinute),
      height: point ? 20 : heightOf(item.range),
      lane: point ? 0 : lane.lane,
      lanes: point ? 1 : lane.lanes,
      tone: item.entry.tone,
      point,
    };
  });

  const nowTop = nowMinute !== null && nowMinute >= startMinute && nowMinute <= endMinute ? position(nowMinute) : null;

  return {
    startMinute,
    endMinute,
    hourHeight,
    totalHeight: (span / 60) * hourHeight,
    hours,
    blocks: [...busyBlocks, ...entryBlocks],
    unscheduled: entries.filter((entry) => entry.slot === null),
    nowTop,
  };
}

/** 把当前时刻滚到滚动视口正中；靠近上下边缘时收在可滚动范围里。 */
export function focusScrollTop(nowTop: number, viewportHeight: number, totalHeight: number): number {
  const max = Math.max(0, totalHeight - viewportHeight);
  return Math.max(0, Math.min(nowTop - viewportHeight / 2, max));
}

/**
 * 固定项是时间点：同一分钟开始的多条（比如两个 10:00 的打卡）合成一行，
 * 标题用「、」连起来，避免两个点画在同一个位置互相压字。
 */
export function packPointEntries(entries: TimelineEntry[]): TimelineEntry[] {
  const merged = new Map<string, TimelineEntry>();
  const packed: TimelineEntry[] = [];
  for (const entry of entries) {
    if (entry.point !== true || entry.slot === null) {
      packed.push(entry);
      continue;
    }
    const key = `${entry.slot.start}|${entry.slot.end}`;
    const hit = merged.get(key);
    if (hit === undefined) {
      const copy = { ...entry };
      merged.set(key, copy);
      packed.push(copy);
      continue;
    }
    hit.title = `${hit.title}、${entry.title}`;
  }
  return packed;
}
