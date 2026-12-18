import { describe, expect, it } from 'vitest';
import type { Task, TodayEntry, TodayItem } from '@elastic-reminder/domain';
import type { AckInfo } from '../src/data/ackClient';
import { needsStartConfirm, splitStartConfirm } from '../src/app/routineOrder';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-a',
    parentId: null,
    title: '呼吸1',
    note: '',
    kind: 'routine',
    tags: [],
    weight: 'medium',
    progress: 0,
    status: 'today',
    cycle: 'daily',
    cycleWeekday: null,
    estimatedMinutes: null,
    fixedTime: null,
    category: '自我提升',
    order: 0,
    lastTouchedAt: '2026-12-18T00:00:00.000Z',
    lastRejectedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<TodayEntry> = {}): TodayEntry {
  return {
    id: 'entry-a',
    date: '2026-12-18',
    taskId: 'task-a',
    source: 'routine',
    order: 0,
    recommendedSlot: { start: '09:00', end: '09:30' },
    suggestedSlot: null,
    slotIgnored: false,
    aiReason: '',
    completedAt: null,
    skippedAt: null,
    closedAt: null,
    createdAt: '2026-12-18T00:00:00.000Z',
    ...overrides,
  };
}

function makeItem(id: string, start: string): TodayItem {
  return {
    entry: makeEntry({ id: `entry-${id}`, taskId: `task-${id}`, recommendedSlot: { start, end: start } }),
    task: makeTask({ id: `task-${id}`, title: `固定项 ${id}` }),
    parent: null,
    stepIndex: null,
  };
}

function makeAck(entryId: string, overrides: Partial<AckInfo> = {}): AckInfo {
  return {
    entryId,
    date: '2026-12-18',
    taskId: entryId.replace('entry-', 'task-'),
    attempts: 1,
    lastSentAt: '2026-12-18T09:00:00.000Z',
    status: 'pending',
    confirmedAt: null,
    abandonedAt: null,
    ...overrides,
  };
}

function ackMap(...records: AckInfo[]): Map<string, AckInfo> {
  return new Map(records.map((record) => [record.entryId, record]));
}

describe('needsStartConfirm', () => {
  it('推过提醒、还没确认时才要顶置顶', () => {
    expect(needsStartConfirm(makeAck('entry-a'))).toBe(true);
    expect(needsStartConfirm(makeAck('entry-a', { status: 'confirmed', confirmedAt: '2026-12-18T09:02:00.000Z' }))).toBe(false);
    expect(needsStartConfirm(makeAck('entry-a', { status: 'abandoned', abandonedAt: '2026-12-18T09:15:00.000Z' }))).toBe(false);
    expect(needsStartConfirm(makeAck('entry-a', { attempts: 0 }))).toBe(false);
    expect(needsStartConfirm(undefined)).toBe(false);
    expect(needsStartConfirm(null)).toBe(false);
  });
});

describe('splitStartConfirm', () => {
  it('把需要确认开始的条目摘到最前面，其余留给分类分组', () => {
    const first = makeItem('a', '09:00');
    const second = makeItem('b', '10:00');
    const third = makeItem('c', '11:00');
    const buckets = splitStartConfirm(
      [first, second, third],
      ackMap(makeAck('entry-c')),
    );

    expect(buckets.pending.map((item) => item.entry.id)).toEqual(['entry-c']);
    expect(buckets.rest.map((item) => item.entry.id)).toEqual(['entry-a', 'entry-b']);
  });

  it('置顶段里保持原来的时间顺序', () => {
    const buckets = splitStartConfirm(
      [makeItem('a', '09:00'), makeItem('b', '10:00'), makeItem('c', '11:00')],
      ackMap(makeAck('entry-a'), makeAck('entry-c')),
    );

    expect(buckets.pending.map((item) => item.entry.id)).toEqual(['entry-a', 'entry-c']);
    expect(buckets.rest.map((item) => item.entry.id)).toEqual(['entry-b']);
  });

  it('没推过提醒、已确认、已放弃都留在分类里', () => {
    const buckets = splitStartConfirm(
      [makeItem('a', '09:00'), makeItem('b', '10:00'), makeItem('c', '11:00')],
      ackMap(
        makeAck('entry-a', { status: 'confirmed', confirmedAt: '2026-12-18T09:01:00.000Z' }),
        makeAck('entry-b', { status: 'abandoned', abandonedAt: '2026-12-18T09:20:00.000Z' }),
      ),
    );

    expect(buckets.pending).toEqual([]);
    expect(buckets.rest.map((item) => item.entry.id)).toEqual(['entry-a', 'entry-b', 'entry-c']);
  });

  it('确认后从置顶段回到分类', () => {
    const items = [makeItem('a', '09:00'), makeItem('b', '10:00')];
    const before = splitStartConfirm(items, ackMap(makeAck('entry-b')));
    const after = splitStartConfirm(
      items,
      ackMap(makeAck('entry-b', { status: 'confirmed', confirmedAt: '2026-12-18T10:01:00.000Z' })),
    );

    expect(before.pending.map((item) => item.entry.id)).toEqual(['entry-b']);
    expect(after.pending).toEqual([]);
    expect(after.rest.map((item) => item.entry.id)).toEqual(['entry-a', 'entry-b']);
  });
});
