import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const TASK = {
  id: 't-import',
  parentId: null,
  title: '导入的任务',
  note: '',
  kind: 'flexible',
  tags: [],
  weight: 'medium',
  progress: 30,
  status: 'pool',
  cycle: null,
  estimatedMinutes: null,
  order: 0,
  lastTouchedAt: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  archivedAt: null,
};

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp(createContainer(':memory:'));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function post(body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/import', () => {
  it('导入任务后可从库里查到', async () => {
    const response = await post({ version: 1, exportedAt: '2026-12-01T00:00:00.000Z', tasks: [TASK], dayPlans: [] });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ tasks: 1, dayPlans: 0 });

    const listed = await fetch(`${baseUrl}/api/tasks`);
    const tasks = (await listed.json()) as { id: string; progress: number }[];
    expect(tasks.find((task) => task.id === TASK.id)?.progress).toBe(30);
  });

  it('不支持的版本返回 409', async () => {
    expect((await post({ version: 2, tasks: [], dayPlans: [] })).status).toBe(409);
  });

  it('结构不合法返回 400', async () => {
    expect((await post({ version: 1, tasks: [{ id: 'x' }], dayPlans: [] })).status).toBe(400);
  });
});
