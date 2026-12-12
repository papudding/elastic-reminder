import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileReminderStore } from '../src/reminders/reminderStore.js';
import { createReminderScheduler } from '../src/reminders/reminderScheduler.js';
import type { BarkSender } from '../src/reminders/bark.js';
import type { Notification } from '@elastic-reminder/domain';

function tempStore() {
  const dir = mkdtempSync(join(tmpdir(), 'elastic-reminder-state-'));
  return createFileReminderStore(join(dir, 'reminders.json'));
}

function recordingSender(configured = true): { sent: Notification[]; sender: BarkSender } {
  const sent: Notification[] = [];
  return {
    sent,
    sender: {
      configured,
      lastError: null,
      send: async (notification) => {
        sent.push(notification);
        return true;
      },
    },
  };
}

function schedulerAt(store: ReturnType<typeof tempStore>, sender: BarkSender, clockText: string) {
  const [date, time] = clockText.split('T');
  return createReminderScheduler({
    store,
    sender,
    clock: { now: () => new Date(`${date}T${time}:00`) },
    logger: () => undefined,
  });
}

const ALL = ['09:00', '14:00', '17:00', '22:00'];

describe('服务端提醒调度', () => {
  it('页面同步过设置后，到点推一次，同一天不重复', async () => {
    const store = tempStore();
    await store.saveSchedule({ reviewNodes: ALL, notificationsEnabled: true }, new Date('2026-12-12T08:00:00'));
    const { sent, sender } = recordingSender();

    expect(await schedulerAt(store, sender, '2026-12-12T09:00').tick()).toBe('09:00');
    expect(await schedulerAt(store, sender, '2026-12-12T09:03').tick()).toBeNull();
    expect(sent.map((n) => n.node)).toEqual(['09:00']);
    expect(sent[0]?.body).toContain('今天该抽');
  });

  it('没同步过设置就一条都不推', async () => {
    const { sent, sender } = recordingSender();
    expect(await schedulerAt(tempStore(), sender, '2026-12-12T09:00').tick()).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it('关掉通知后不推', async () => {
    const store = tempStore();
    await store.saveSchedule({ reviewNodes: ALL, notificationsEnabled: false }, new Date('2026-12-12T08:00:00'));
    const { sent, sender } = recordingSender();
    expect(await schedulerAt(store, sender, '2026-12-12T09:00').tick()).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it('晚超过 90 分钟只记已过，不补推', async () => {
    const store = tempStore();
    await store.saveSchedule({ reviewNodes: ALL, notificationsEnabled: true }, new Date('2026-12-12T08:00:00'));
    const { sent, sender } = recordingSender();
    expect(await schedulerAt(store, sender, '2026-12-12T16:30').tick()).toBeNull();
    expect(sent).toHaveLength(0);
    const state = await store.read();
    expect(state.pushed['2026-12-12']).toEqual(['09:00', '14:00']);
  });

  it('第二天照常推', async () => {
    const store = tempStore();
    await store.saveSchedule({ reviewNodes: ALL, notificationsEnabled: true }, new Date('2026-12-12T08:00:00'));
    const { sent, sender } = recordingSender();
    await schedulerAt(store, sender, '2026-12-12T09:00').tick();
    await schedulerAt(store, sender, '2026-12-13T14:00').tick();
    expect(sent.map((n) => n.node)).toEqual(['09:00', '14:00']);
  });

  it('没配 Bark 时直接跳过，不读设置', async () => {
    const store = tempStore();
    await store.saveSchedule({ reviewNodes: ALL, notificationsEnabled: true }, new Date('2026-12-12T08:00:00'));
    const { sent, sender } = recordingSender(false);
    expect(await schedulerAt(store, sender, '2026-12-12T09:00').tick()).toBeNull();
    expect(sent).toHaveLength(0);
  });
});
