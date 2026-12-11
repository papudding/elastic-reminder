import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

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

describe('GET /api/health', () => {
  it('返回 ok', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: 'ok' });
  });
});

describe('任务库读路径', () => {
  it('空库返回空数组', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([]);
  });

  it('未知任务返回 404', async () => {
    const response = await fetch(`${baseUrl}/api/tasks/missing`);
    expect(response.status).toBe(404);
  });
});

describe('写路径占位', () => {
  it('新增任务返回 501 并带上 FR 编号', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: '看书', kind: 'flexible' }),
    });
    expect(response.status).toBe(501);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('FR-01');
  });

  it('参数不合法返回 400', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'flexible' }),
    });
    expect(response.status).toBe(400);
  });
});
