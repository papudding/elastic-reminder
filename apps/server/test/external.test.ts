import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const APP_TOKEN = 'app-token';
const EXTERNAL_TOKEN = 'external-token';
const DATE = '2026-12-11';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp(createContainer(':memory:'), {
    token: APP_TOKEN,
    externalToken: EXTERNAL_TOKEN,
  });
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

async function call(
  method: string,
  path: string,
  body?: unknown,
  token: string | null = EXTERNAL_TOKEN,
): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== null) {
    headers.authorization = `Bearer ${token}`;
  }
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function seedTask(title: string, kind: 'flexible' | 'routine' = 'flexible'): Promise<string> {
  const created = await call('POST', '/api/tasks', { title, kind, cycle: kind === 'routine' ? 'daily' : null }, APP_TOKEN);
  const task = (await created.json()) as { id: string };
  return task.id;
}

describe('外部接口鉴权（FR-111）', () => {
  it('没带 token 返回 401', async () => {
    expect((await call('POST', '/api/external/tasks', { title: 'x' }, null)).status).toBe(401);
  });

  it('token 不对返回 401', async () => {
    expect((await call('POST', '/api/external/tasks', { title: 'x' }, 'wrong')).status).toBe(401);
  });

  it('本机 app token 不能当外部 token 用', async () => {
    expect((await call('POST', '/api/external/tasks', { title: 'x' }, APP_TOKEN)).status).toBe(401);
  });

  it('外部 token 不能读写其他接口', async () => {
    expect((await call('GET', '/api/tasks', undefined, EXTERNAL_TOKEN)).status).toBe(401);
    expect((await call('GET', '/api/export', undefined, EXTERNAL_TOKEN)).status).toBe(401);
    expect((await call('PUT', '/api/settings', { drawCountMax: 5 }, EXTERNAL_TOKEN)).status).toBe(401);
  });
});

describe('外部接口写入范围（FR-76 / FR-111）', () => {
  it('创建弹性任务', async () => {
    const response = await call('POST', '/api/external/tasks', {
      title: '外部 AI 加的任务',
      tags: ['work'],
      weight: 'light',
      estimatedMinutes: 15,
    });

    expect(response.status).toBe(201);
    const task = (await response.json()) as { kind: string; status: string; title: string };
    expect(task).toMatchObject({ kind: 'flexible', status: 'pool', title: '外部 AI 加的任务' });
  });

  it('创建时带不允许的字段返回 400', async () => {
    expect((await call('POST', '/api/external/tasks', { title: 'x', status: 'today' })).status).toBe(400);
    expect((await call('POST', '/api/external/tasks', { title: 'x', kind: 'routine' })).status).toBe(400);
    expect((await call('POST', '/api/external/tasks', { title: 'x', progress: 50 })).status).toBe(400);
  });

  it('修改在库弹性任务', async () => {
    const id = await seedTask('待改标题');

    const response = await call('PATCH', `/api/external/tasks/${id}`, { title: '外部改过的标题' });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ title: '外部改过的标题' });
  });

  it('不能修改今日任务与固定项', async () => {
    const id = await seedTask('今日任务');
    await call('POST', '/api/draw/specific', { date: DATE, taskId: id }, APP_TOKEN);
    const routineId = await seedTask('固定项', 'routine');

    expect((await call('PATCH', `/api/external/tasks/${id}`, { title: '改' })).status).toBe(403);
    expect((await call('PATCH', `/api/external/tasks/${routineId}`, { title: '改' })).status).toBe(403);
  });

  it('删除在库弹性任务', async () => {
    const id = await seedTask('待删除');

    expect((await call('DELETE', `/api/external/tasks/${id}`)).status).toBe(204);
    expect((await call('GET', `/api/tasks/${id}`, undefined, APP_TOKEN)).status).toBe(404);
  });

  it('不能删除今日任务与固定项', async () => {
    const id = await seedTask('今日任务二');
    await call('POST', '/api/draw/specific', { date: DATE, taskId: id }, APP_TOKEN);
    const routineId = await seedTask('固定项二', 'routine');

    expect((await call('DELETE', `/api/external/tasks/${id}`)).status).toBe(403);
    expect((await call('DELETE', `/api/external/tasks/${routineId}`)).status).toBe(403);
  });

  it('未知任务返回 404', async () => {
    expect((await call('PATCH', '/api/external/tasks/ghost', { title: 'x' })).status).toBe(404);
  });
});

describe('未配置外部 token 时', () => {
  it('外部接口整体返回 503', async () => {
    const app = createApp(createContainer(':memory:'));
    const local = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => local.once('listening', () => resolve()));
    const url = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;

    const response = await fetch(`${url}/api/external/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'x' }),
    });
    expect(response.status).toBe(503);

    local.closeAllConnections();
    await new Promise<void>((resolve) => local.close(() => resolve()));
  });
});
