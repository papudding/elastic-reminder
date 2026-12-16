import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Notification } from '@elastic-reminder/domain';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';
import { createFileReminderStore } from '../src/reminders/reminderStore.js';
import type { BarkSender } from '../src/reminders/bark.js';

const sent: Notification[] = [];
let lastError: string | null = null;
const sender: BarkSender = {
  configured: true,
  get lastError() {
    return lastError;
  },
  send: async (notification) => {
    sent.push(notification);
    return lastError === null;
  },
};

let server: Server;
let baseUrl: string;
const store = createFileReminderStore(join(mkdtempSync(join(tmpdir(), 'elastic-route-')), 'reminders.json'));

beforeAll(async () => {
  const app = createApp(createContainer(':memory:'), { notifications: { store, sender } });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function put(path: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('提醒路由', () => {
  it('把节点时间同步上去，状态里能读回来', async () => {
    const response = await put('/api/reminders/schedule', {
      reviewNodes: ['09:00', '22:00'],
      notificationsEnabled: true,
    });
    expect(response.status).toBe(200);
    const status = (await (await fetch(`${baseUrl}/api/reminders/status`)).json()) as {
      configured: boolean;
      reviewNodes: string[];
      notificationsEnabled: boolean;
      syncedAt: string | null;
    };
    expect(status).toMatchObject({ configured: true, reviewNodes: ['09:00', '22:00'], notificationsEnabled: true });
    expect(typeof status.syncedAt).toBe('string');
  });

  it('节点写错直接 400', async () => {
    const response = await put('/api/reminders/schedule', { reviewNodes: ['25:00'], notificationsEnabled: true });
    expect(response.status).toBe(400);
  });

  it('23:59 也能同步，不再只认四个固定节点', async () => {
    const response = await put('/api/reminders/schedule', {
      reviewNodes: ['09:00', '14:00', '17:00', '23:59'],
      notificationsEnabled: true,
    });

    expect(response.status).toBe(200);
    const status = (await (await fetch(`${baseUrl}/api/reminders/status`)).json()) as {
      reviewNodes: string[];
    };
    expect(status.reviewNodes).toContain('23:59');
  });

  it('测试通知真的走 sender', async () => {
    const response = await fetch(`${baseUrl}/api/reminders/test`, { method: 'POST' });
    expect(await response.json()).toEqual({ ok: true, reason: null });
    expect(sent.at(-1)?.body).toContain('测试通知');
  });

  it('推送失败时把 Bark 的原因回给页面', async () => {
    lastError = 'Bark 拒绝：device token 不存在';
    try {
      const response = await fetch(`${baseUrl}/api/reminders/test`, { method: 'POST' });
      expect(await response.json()).toEqual({ ok: false, reason: 'Bark 拒绝：device token 不存在' });
    } finally {
      lastError = null;
    }
  });
});
