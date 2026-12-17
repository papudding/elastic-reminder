import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Task } from '@elastic-reminder/domain';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

function localDateOf(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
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

async function send(path: string, method: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

interface PoolPageData {
  tasks: Task[];
}

describe('任务库页读取', () => {
  it('任务已经在今日清单里、状态还写着在库时，读任务库会归位', async () => {
    const created = await send('/api/tasks', 'POST', { title: '填 ITKPI', kind: 'flexible' });
    expect(created.status).toBe(201);
    const task = (await created.json()) as Task;

    const drawn = await send('/api/draw/specific', 'POST', { date: today, taskId: task.id });
    expect(drawn.status).toBe(201);

    // 旧版本「约期任务当天进清单」只写条目、不改状态，之后改了约期就再没人修它。
    const forced = await send(`/api/repos/tasks/${task.id}`, 'PUT', { ...task, status: 'pool' });
    expect(forced.status).toBe(200);

    const response = await fetch(`${baseUrl}/api/page/pool?date=${today}`);
    expect(response.status).toBe(200);
    const page = (await response.json()) as PoolPageData;

    expect(page.tasks.find((candidate) => candidate.id === task.id)?.status).toBe('today');
  });

  it('不带 date 也能读任务库', async () => {
    const response = await fetch(`${baseUrl}/api/page/pool`);

    expect(response.status).toBe(200);
    const page = (await response.json()) as PoolPageData;
    expect(Array.isArray(page.tasks)).toBe(true);
  });
});
