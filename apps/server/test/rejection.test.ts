import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const DATE = '2026-12-11';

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

describe('换一条 / 放回库里的负反馈（FR-70）', () => {
  it('放回库里后 rejected_at 存进 SQLite', async () => {
    const created = await post('/api/tasks', { title: '写报告', kind: 'flexible', weight: 'light' });
    expect(created.status).toBe(201);
    const task = (await created.json()) as { id: string };

    const drawn = await post('/api/draw', { date: DATE, count: 1 });
    expect(drawn.status).toBe(201);
    const result = (await drawn.json()) as { entries: { id: string }[] };
    const entryId = result.entries[0]?.id ?? '';
    expect(entryId).not.toBe('');

    const before = await fetch(`${baseUrl}/api/tasks/${task.id}`);
    expect(((await before.json()) as { lastRejectedAt: string | null }).lastRejectedAt).toBeNull();

    const returned = await post(`/api/today/entries/${entryId}/return`, { date: DATE });
    expect(returned.status).toBe(200);

    const after = await fetch(`${baseUrl}/api/tasks/${task.id}`);
    const body = (await after.json()) as { lastRejectedAt: string | null; status: string };
    expect(body.status).toBe('pool');
    expect(typeof body.lastRejectedAt).toBe('string');
  });
});
