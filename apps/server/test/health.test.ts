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
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GET /api/health', () => {
  it('返回 ok', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: 'ok' });
  });
});

describe('任务库', () => {
  it('空库返回空数组', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([]);
  });

  it('新增任务后可在库里查到', async () => {
    const created = await post('/api/tasks', { title: '看书', kind: 'flexible', weight: 'light' });
    expect(created.status).toBe(201);
    const task = (await created.json()) as { id: string; status: string };
    expect(task.status).toBe('pool');

    const listed = await fetch(`${baseUrl}/api/tasks`);
    const tasks = (await listed.json()) as { id: string }[];
    expect(tasks.some((item) => item.id === task.id)).toBe(true);
  });

  it('参数不合法返回 400', async () => {
    const response = await post('/api/tasks', { kind: 'flexible' });
    expect(response.status).toBe(400);
  });

  it('未知任务返回 404', async () => {
    const response = await fetch(`${baseUrl}/api/tasks/missing`);
    expect(response.status).toBe(404);
  });
});

describe('每日主流程', () => {
  it('打开当天会抽取任务，关闭当天把未完成的放回库', async () => {
    await post('/api/tasks', { title: '写报告', kind: 'flexible', weight: 'light' });

    const opened = await post('/api/today/open', { date: DATE });
    expect(opened.status).toBe(200);
    const items = (await opened.json()) as { entry: { source: string } }[];
    expect(items.length).toBeGreaterThan(0);

    const closed = await post('/api/today/close', { date: DATE });
    expect(closed.status).toBe(200);
    const recycled = (await closed.json()) as { status: string }[];
    expect(recycled.every((task) => task.status === 'pool')).toBe(true);

    const today = await fetch(`${baseUrl}/api/today?date=${DATE}`);
    await expect(today.json()).resolves.toEqual([]);
  });
});
