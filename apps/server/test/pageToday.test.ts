import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

function localDateOf(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

interface PageData {
  items: { entry: { id: string; source: string } }[];
}

const today = localDateOf();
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

async function getPage(): Promise<PageData> {
  const response = await fetch(`${baseUrl}/api/page/today?date=${today}`);
  expect(response.status).toBe(200);
  return (await response.json()) as PageData;
}

describe('今日页读取', () => {
  it('放回全部弹性任务后刷新，不会立刻自动再抽', async () => {
    for (const title of ['写报告', '回消息']) {
      expect((await post('/api/tasks', { title, kind: 'flexible', weight: 'light' })).status).toBe(201);
    }
    const first = await getPage();
    const flexible = first.items.filter((item) => item.entry.source !== 'routine');
    expect(flexible).toHaveLength(2);

    for (const item of flexible) {
      const returned = await post(`/api/today/entries/${item.entry.id}/return`, { date: today });
      expect(returned.status).toBe(200);
    }

    const second = await getPage();
    expect(second.items.filter((item) => item.entry.source !== 'routine')).toHaveLength(0);
  });
});
