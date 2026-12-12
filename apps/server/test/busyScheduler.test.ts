import { describe, expect, it } from 'vitest';
import type { BusyBlock, DayContext } from '@elastic-reminder/domain';
import type { BarkSender } from '../src/reminders/bark.js';

type Notification = Parameters<BarkSender['send']>[0];
import { createBusyScheduler } from '../src/reminders/busyScheduler.js';

function block(overrides: Partial<BusyBlock>): BusyBlock {
  return {
    id: 'b1',
    start: '10:00',
    end: '11:00',
    label: '开发供应链技术小组月会',
    note: '西 3-2',
    remindMinutes: 10,
    remindPaused: false,
    allDay: false,
    source: 'calendar',
    ...overrides,
  };
}

function harness(blocks: BusyBlock[], configured = true) {
  const sent: Notification[] = [];
  let now = new Date('2026-12-14T09:50:00+08:00');
  const context: DayContext = { date: '2026-12-14', dayType: 'workday', busyBlocks: blocks, cycleOverride: null };
  const scheduler = createBusyScheduler({
    dayContexts: { get: async () => context },
    sender: {
      configured,
      lastError: null,
      send: async (notification) => {
        sent.push(notification);
        return true;
      },
    },
    clock: { now: () => now },
    logger: () => {},
  });
  return { sent, scheduler, at: (iso: string) => (now = new Date(iso)) };
}

describe('忙碌时段提醒', () => {
  it('到提前量就推一条，带标题和时间', async () => {
    const { sent, scheduler, at } = harness([block({})]);
    at('2026-12-14T09:50:10+08:00');
    expect(await scheduler.tick()).toBe(1);
    expect(sent[0]?.title).toBe('10 分钟后：开发供应链技术小组月会');
    expect(sent[0]?.body).toBe('10:00–11:00 · 西 3-2');
  });

  it('同一条只推一次', async () => {
    const { sent, scheduler, at } = harness([block({})]);
    at('2026-12-14T09:50:10+08:00');
    await scheduler.tick();
    at('2026-12-14T09:50:40+08:00');
    expect(await scheduler.tick()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('暂停提醒的不推', async () => {
    const { sent, scheduler, at } = harness([block({ remindPaused: true })]);
    at('2026-12-14T09:50:10+08:00');
    expect(await scheduler.tick()).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('全天、不提醒、已过窗口的都不推', async () => {
    const { sent, scheduler, at } = harness([
      block({ id: 'all', allDay: true }),
      block({ id: 'no-remind', remindMinutes: null }),
    ]);
    at('2026-12-14T09:50:10+08:00');
    expect(await scheduler.tick()).toBe(0);
    at('2026-12-14T11:00:00+08:00');
    expect(await scheduler.tick()).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('没配 Bark 时什么都不做', async () => {
    const { sent, scheduler, at } = harness([block({})], false);
    at('2026-12-14T09:50:10+08:00');
    expect(await scheduler.tick()).toBe(0);
    expect(sent).toHaveLength(0);
  });
});
