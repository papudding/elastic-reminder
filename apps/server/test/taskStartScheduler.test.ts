import { describe, expect, it } from 'vitest';
import {
  settingsSchema,
  type Notification,
  type Settings,
  type Task,
  type TodayEntry,
  type TodayItem,
} from '@elastic-reminder/domain';
import type { BarkSender } from '../src/reminders/bark.js';
import { createTaskStartScheduler } from '../src/reminders/taskStartScheduler.js';

const DATE = '2026-12-17';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    parentId: null,
    title: 'ITKPI填写',
    note: '',
    kind: 'flexible',
    tags: ['work'],
    weight: 'heavy',
    progress: 0,
    status: 'today',
    cycle: null,
    cycleWeekday: null,
    lastRejectedAt: null,
    estimatedMinutes: 60,
    fixedTime: null,
    order: 0,
    lastTouchedAt: '2026-12-17T00:00:00.000Z',
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function entry(overrides: Partial<TodayEntry> = {}): TodayEntry {
  return {
    id: 'entry-1',
    date: DATE,
    taskId: 'task-1',
    source: 'draw',
    order: 0,
    recommendedSlot: { start: '13:00', end: '14:00' },
    suggestedSlot: null,
    slotIgnored: false,
    aiReason: '午后专注',
    completedAt: null,
    skippedAt: null,
    closedAt: null,
    createdAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
}

function item(overrides: { task?: Partial<Task>; entry?: Partial<TodayEntry> } = {}): TodayItem {
  return {
    task: task(overrides.task),
    parent: null,
    stepIndex: null,
    entry: entry(overrides.entry),
  };
}

function harness(options: {
  at: string;
  items?: TodayItem[];
  settings?: Partial<Settings>;
  senderConfigured?: boolean;
}) {
  const sent: Notification[] = [];
  let now = new Date(options.at);
  let items = options.items ?? [item()];
  const sender: BarkSender = {
    configured: options.senderConfigured ?? true,
    lastError: null,
    send: async (notification) => {
      sent.push(notification);
      return true;
    },
  };
  const scheduler = createTaskStartScheduler({
    today: { getToday: async () => items },
    settings: { get: async () => settingsSchema.parse(options.settings ?? {}) },
    sender,
    clock: { now: () => now },
    publicUrl: 'https://example.com',
    logger: () => undefined,
  });
  return {
    sent,
    scheduler,
    at(next: string) {
      now = new Date(next);
    },
    setItems(next: TodayItem[]) {
      items = next;
    },
  };
}

describe('弹性任务开始前提醒', () => {
  it('提前 10 分钟推一条，带时段和回清单的链接', async () => {
    const h = harness({ at: `${DATE}T12:50:10+08:00` });

    expect(await h.scheduler.tick()).toBe(1);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]?.title).toBe('10 分钟后：ITKPI填写');
    expect(h.sent[0]?.body).toBe('13:00–14:00 · 约 60 分钟');
    expect(h.sent[0]?.url).toBe('https://example.com/?focus=entry-1');
  });

  it('还没到提醒点时不推，同一个时段只推一次', async () => {
    const h = harness({ at: `${DATE}T12:49:30+08:00` });
    expect(await h.scheduler.tick()).toBe(0);

    h.at(`${DATE}T12:50:10+08:00`);
    expect(await h.scheduler.tick()).toBe(1);
    expect(await h.scheduler.tick()).toBe(0);
    expect(h.sent).toHaveLength(1);
  });

  it('设置成 0 时到点推「该开始了」', async () => {
    const h = harness({
      at: `${DATE}T13:00:05+08:00`,
      settings: { taskRemindMinutes: 0 },
    });

    expect(await h.scheduler.tick()).toBe(1);
    expect(h.sent[0]?.title).toBe('该开始了：ITKPI填写');
  });

  it('完成、固定项、没有时段和关闭提醒时都不推', async () => {
    const completed = harness({
      at: `${DATE}T12:50:10+08:00`,
      items: [item({ entry: { completedAt: '2026-12-17T04:00:00.000Z' } })],
    });
    const routine = harness({
      at: `${DATE}T12:50:10+08:00`,
      items: [item({ task: { kind: 'routine', fixedTime: '13:00' } })],
    });
    const unscheduled = harness({
      at: `${DATE}T12:50:10+08:00`,
      items: [item({ entry: { recommendedSlot: null } })],
    });
    const off = harness({
      at: `${DATE}T12:50:10+08:00`,
      settings: { taskRemindMinutes: null },
    });
    const noBark = harness({ at: `${DATE}T12:50:10+08:00`, senderConfigured: false });

    expect(await completed.scheduler.tick()).toBe(0);
    expect(await routine.scheduler.tick()).toBe(0);
    expect(await unscheduled.scheduler.tick()).toBe(0);
    expect(await off.scheduler.tick()).toBe(0);
    expect(await noBark.scheduler.tick()).toBe(0);
  });

  it('时段挪了以后按新时段再提醒一次', async () => {
    const h = harness({ at: `${DATE}T12:50:10+08:00` });
    expect(await h.scheduler.tick()).toBe(1);

    h.at(`${DATE}T14:50:10+08:00`);
    h.setItems([item({ entry: { recommendedSlot: { start: '15:00', end: '16:00' } } })]);

    expect(await h.scheduler.tick()).toBe(1);
    expect(h.sent[1]?.title).toBe('10 分钟后：ITKPI填写');
  });

  it('错过点火时间但在开始前，仍按剩余分钟补一条', async () => {
    const late = harness({ at: `${DATE}T12:54:00+08:00` });
    expect(await late.scheduler.tick()).toBe(1);
    expect(late.sent[0]?.title).toBe('6 分钟后：ITKPI填写');

    const justBefore = harness({ at: `${DATE}T12:56:00+08:00` });
    expect(await justBefore.scheduler.tick()).toBe(1);
    expect(justBefore.sent[0]?.title).toBe('4 分钟后：ITKPI填写');
  });

  it('开始后超过 5 分钟就不再补，任务条目是到点才排进来的也能收到', async () => {
    const drawnAtStart = harness({ at: `${DATE}T13:00:20+08:00` });
    expect(await drawnAtStart.scheduler.tick()).toBe(1);
    expect(drawnAtStart.sent[0]?.title).toBe('该开始了：ITKPI填写');

    const tooLate = harness({ at: `${DATE}T13:06:00+08:00` });
    expect(await tooLate.scheduler.tick()).toBe(0);
  });
});
