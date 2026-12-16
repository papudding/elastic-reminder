import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const DATE = '2026-12-15';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp(createContainer(':memory:'));
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function send(method: 'POST' | 'PUT', path: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/review/run 自定义收官时间', () => {
  it('23:59 能直接触发收官，把没打卡的固定项收起来', async () => {
    const saved = await send('PUT', '/api/settings', {
      reviewNodes: ['09:00', '14:00', '17:00'],
      closingTime: '23:59',
    });
    expect(saved.status).toBe(200);

    const created = await send('POST', '/api/routines', {
      title: '收官固定项',
      kind: 'routine',
      cycle: 'daily',
    });
    expect(created.status).toBe(201);

    const opened = await fetch(`${baseUrl}/api/page/today?date=${DATE}`);
    expect(opened.status).toBe(200);

    const closed = await send('POST', '/api/review/run', { node: '23:59', date: DATE });
    expect(closed.status).toBe(200);
    const result = (await closed.json()) as { ran: boolean };
    expect(result.ran).toBe(true);

    const page = (await (await fetch(`${baseUrl}/api/page/today?date=${DATE}`)).json()) as {
      items: unknown[];
    };
    expect(page.items).toHaveLength(0);
  });
});
