import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const WEDNESDAY = '2026-12-16';
const THURSDAY = '2026-12-17';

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

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('每周固定项（FR-75）', () => {
  it('cycleWeekday 存进 SQLite 并读回来', async () => {
    const created = await post('/api/routines', {
      title: '下班跑步',
      kind: 'routine',
      cycle: 'weekly',
      cycleWeekday: 3,
    });
    expect(created.status).toBe(201);
    const task = (await created.json()) as { cycle: string; cycleWeekday: number };
    expect(task.cycle).toBe('weekly');
    expect(task.cycleWeekday).toBe(3);

    const listed = (await (await fetch(`${baseUrl}/api/routines`)).json()) as {
      cycle: string;
      cycleWeekday: number;
    }[];
    expect(listed.find((item) => item.cycle === 'weekly')?.cycleWeekday).toBe(3);
  });

  it('只在周三投放，周四没有', async () => {
    await post('/api/today/open', { date: THURSDAY });
    const thursday = (await (await fetch(`${baseUrl}/api/today?date=${THURSDAY}`)).json()) as unknown[];
    expect(thursday).toHaveLength(0);

    await post('/api/today/open', { date: WEDNESDAY });
    const wednesday = (await (await fetch(`${baseUrl}/api/today?date=${WEDNESDAY}`)).json()) as unknown[];
    expect(wednesday).toHaveLength(1);
  });

  it('每周固定项缺周几时被拒绝', async () => {
    const res = await post('/api/routines', {
      title: '没写周几',
      kind: 'routine',
      cycle: 'weekly',
    });
    expect(res.status).toBe(400);
  });
});
