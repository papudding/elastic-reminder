import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const TOKEN = 'ext-token';
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const container = createContainer(':memory:');
  await container.services.routines.createRoutine({
    title: '喝水',
    kind: 'routine',
    cycle: 'daily',
    fixedTime: '23:59',
  });
  await container.services.routines.materializeForDate('2026-12-13');
  const app = createApp(container, {
    externalToken: TOKEN,
    notifications: { store: container.reminders, sender: { configured: false, send: async () => ({ ok: true, reason: null }) } as never },
    ack: { store: container.acks, secret: 'secret', publicUrl: 'http://example.test' },
    reminders: { store: container.reminders } as never,
    clock: { now: () => new Date('2026-12-13T09:00:00+08:00') },
  } as never);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('GET /api/external/reminders/today', () => {
  it('没 token 拒绝', async () => {
    const res = await fetch(`${baseUrl}/api/external/reminders/today`);
    expect(res.status).toBe(401);
  });

  it('返回今天的条目、时刻与剩余分钟', async () => {
    const res = await fetch(`${baseUrl}/api/external/reminders/today`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { date: string; items: { title: string; time: string | null; status: string }[] };
    expect(body.date).toBe('2026-12-13');
    expect(body.items[0]?.title).toBe('喝水');
    expect(body.items[0]?.time).toBe('23:59');
    expect(body.items[0]?.status).toBe('upcoming');
  });
});
