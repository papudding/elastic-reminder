import { describe, expect, it } from 'vitest';
import type { DayPlan, Notification, Task } from '@elastic-reminder/domain';
import { createAckScheduler } from '../src/ack/scheduler.js';
import type { AckRecord, AckStore } from '../src/ack/store.js';
import type { BarkSender } from '../src/reminders/bark.js';

function memoryStore(): AckStore {
  const records = new Map<string, AckRecord>();
  return {
    get: (entryId) => records.get(entryId) ?? null,
    listByDate: (date) => [...records.values()].filter((record) => record.date === date),
    create(input) {
      const record: AckRecord = {
        entryId: input.entryId,
        date: input.date,
        taskId: input.taskId,
        attempts: 0,
        lastSentAt: null,
        status: 'pending',
        confirmedAt: null,
        abandonedAt: null,
      };
      records.set(input.entryId, record);
      return record;
    },
    markSent(entryId, at) {
      const record = records.get(entryId);
      if (record !== undefined) {
        record.attempts += 1;
        record.lastSentAt = at;
      }
    },
    confirm(entryId, at) {
      const record = records.get(entryId);
      if (record !== undefined && record.status === 'pending') {
        record.status = 'confirmed';
        record.confirmedAt = at;
      }
      return record ?? null;
    },
    abandon(entryId, at) {
      const record = records.get(entryId);
      if (record !== undefined && record.status === 'pending') {
        record.status = 'abandoned';
        record.abandonedAt = at;
      }
      return record ?? null;
    },
  };
}

function routine(overrides: Partial<Task> = {}): Task {
  return {
    id: 'routine-1',
    parentId: null,
    title: '每天喝水',
    note: '',
    kind: 'routine',
    tags: [],
    weight: 'light',
    progress: 0,
    status: 'pool',
    cycle: 'daily',
    cycleWeekday: null,
    lastRejectedAt: null,
    estimatedMinutes: 30,
    fixedTime: '10:00',
    order: 0,
    lastTouchedAt: '2026-12-12T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function planFor(entryId: string, overrides: Partial<DayPlan['entries'][number]> = {}): DayPlan {
  return {
    date: '2026-12-12',
    entries: [
      {
        id: entryId,
        date: '2026-12-12',
        taskId: 'routine-1',
        source: 'routine',
        order: 0,
        recommendedSlot: { start: '10:00', end: '10:30' },
        suggestedSlot: { start: '10:00', end: '10:30' },
        slotIgnored: false,
        aiReason: '',
        completedAt: null,
        skippedAt: null,
        closedAt: null,
        createdAt: '2026-12-12T00:00:00.000Z',
        ...overrides,
      },
    ],
  };
}

function harness(options: {
  at: string;
  plan?: DayPlan;
  routine?: Task;
  senderConfigured?: boolean;
}) {
  const store = memoryStore();
  const sent: Notification[] = [];
  let now = new Date(options.at);
  const sender: BarkSender = {
    configured: options.senderConfigured ?? true,
    lastError: null,
    send: async (notification) => {
      sent.push(notification);
      return true;
    },
  };
  const scheduler = createAckScheduler({
    store,
    routines: { materializeForDate: async () => options.plan ?? planFor('entry-1') },
    tasks: { list: async () => [options.routine ?? routine()] },
    sender,
    clock: { now: () => now },
    secret: 'test-secret',
    publicUrl: 'http://127.0.0.1:8790/',
  });
  return {
    store,
    sent,
    tick: () => scheduler.tick(),
    at(iso: string) {
      now = new Date(iso);
    },
  };
}

describe('固定项到点提醒（确认 / 3 分钟重试 / 5 次放弃）', () => {
  it('没到点不推', async () => {
    const h = harness({ at: '2026-12-12T09:59:00+08:00' });

    expect(await h.tick()).toBe(0);
    expect(h.sent).toHaveLength(0);
  });

  it('到点推第一条，带上确认链接', async () => {
    const h = harness({ at: '2026-12-12T10:00:00+08:00' });

    expect(await h.tick()).toBe(1);
    expect(h.sent[0]?.title).toBe('该开始了：每天喝水');
    expect(h.sent[0]?.url).toMatch(/^http:\/\/127\.0\.0\.1:8790\/ack\/2026-12-12\/entry-1\?t=[0-9a-f]{32}$/);
    expect(h.store.get('entry-1')?.attempts).toBe(1);
  });

  it('3 分钟内不重复提醒，满 3 分钟再推', async () => {
    const h = harness({ at: '2026-12-12T10:00:00+08:00' });
    await h.tick();

    h.at('2026-12-12T10:02:59+08:00');
    expect(await h.tick()).toBe(0);

    h.at('2026-12-12T10:03:00+08:00');
    expect(await h.tick()).toBe(1);
    expect(h.store.get('entry-1')?.attempts).toBe(2);
  });

  it('提醒 5 次后没确认，记为这轮没开始', async () => {
    const h = harness({ at: '2026-12-12T10:00:00+08:00' });
    for (const minute of [0, 3, 6, 9, 12]) {
      h.at(`2026-12-12T10:${String(minute).padStart(2, '0')}:00+08:00`);
      await h.tick();
      expect(h.store.get('entry-1')?.attempts).toBe(minute / 3 + 1);
    }
    expect(h.sent).toHaveLength(5);

    h.at('2026-12-12T10:15:00+08:00');
    expect(await h.tick()).toBe(0);
    expect(h.store.get('entry-1')?.status).toBe('abandoned');
    expect(h.sent).toHaveLength(5);
  });

  it('确认过的不再提醒', async () => {
    const h = harness({ at: '2026-12-12T10:00:00+08:00' });
    await h.tick();
    h.store.confirm('entry-1', '2026-12-12T10:01:00+08:00');

    h.at('2026-12-12T10:03:00+08:00');
    expect(await h.tick()).toBe(0);
    expect(h.store.get('entry-1')?.status).toBe('confirmed');
  });

  it('已完成或已跳过的条目不再提醒', async () => {
    const done = harness({
      at: '2026-12-12T10:05:00+08:00',
      plan: planFor('entry-1', { completedAt: '2026-12-12T10:01:00+08:00' }),
    });
    const skipped = harness({
      at: '2026-12-12T10:05:00+08:00',
      plan: planFor('entry-1', { skippedAt: '2026-12-12T10:01:00+08:00' }),
    });

    expect(await done.tick()).toBe(0);
    expect(await skipped.tick()).toBe(0);
    expect(done.sent).toHaveLength(0);
  });

  it('没配 Bark 时不推也不记账', async () => {
    const h = harness({ at: '2026-12-12T10:05:00+08:00', senderConfigured: false });

    expect(await h.tick()).toBe(0);
    expect(h.store.get('entry-1')).toBeNull();
  });

  it('今天挪过时段就按新时段提醒，不再按固定时间响', async () => {
    const h = harness({
      at: '2026-12-12T10:00:00+08:00',
      plan: planFor('entry-1', {
        recommendedSlot: { start: '15:00', end: '15:30' },
        suggestedSlot: { start: '10:00', end: '10:30' },
      }),
    });

    expect(await h.tick()).toBe(0);
    expect(h.sent).toHaveLength(0);

    h.at('2026-12-12T14:59:00+08:00');
    expect(await h.tick()).toBe(0);

    h.at('2026-12-12T15:00:00+08:00');
    expect(await h.tick()).toBe(1);
    expect(h.store.get('entry-1')?.attempts).toBe(1);
  });

  it('条目还没排时段时退回固定时间', async () => {
    const h = harness({
      at: '2026-12-12T10:00:00+08:00',
      plan: planFor('entry-1', { recommendedSlot: null }),
    });

    expect(await h.tick()).toBe(1);
  });

  it('没设固定时间的固定项不提醒（手动给了时段也不提醒）', async () => {
    const h = harness({
      at: '2026-12-12T10:00:00+08:00',
      plan: planFor('entry-1', { recommendedSlot: null }),
      routine: routine({ fixedTime: null }),
    });
    const slotted = harness({
      at: '2026-12-12T10:00:00+08:00',
      routine: routine({ fixedTime: null }),
    });

    expect(await h.tick()).toBe(0);
    expect(await slotted.tick()).toBe(0);
  });
});
