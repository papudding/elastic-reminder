import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { assertSafeExposure } from '../src/config.js';
import { createContainer } from '../src/container.js';

const TOKEN = 's3cret-token';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp(createContainer(':memory:'), { token: TOKEN });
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

describe('接口鉴权', () => {
  it('没带 token 返回 401', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`);
    expect(response.status).toBe(401);
  });

  it('token 错误返回 401', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`, {
      headers: { authorization: 'Bearer wrong-token' },
    });
    expect(response.status).toBe(401);
  });

  it('token 正确才放行', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(response.status).toBe(200);
  });

  it('写接口同样要鉴权', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: '未授权写入', kind: 'flexible' }),
    });
    expect(response.status).toBe(401);

    const authorized = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ title: '授权写入', kind: 'flexible' }),
    });
    expect(authorized.status).toBe(201);
  });

  it('健康检查免鉴权', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
  });
});

describe('未配 token 时保持原有行为', () => {
  it('本机访问直接放行', async () => {
    const app = createApp(createContainer(':memory:'));
    const local = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => local.once('listening', () => resolve()));
    const url = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;

    const response = await fetch(`${url}/api/tasks`);
    expect(response.status).toBe(200);

    local.closeAllConnections();
    await new Promise<void>((resolve) => local.close(() => resolve()));
  });
});

describe('assertSafeExposure', () => {
  it('只监听回环地址时不需要 token', () => {
    expect(() => assertSafeExposure('127.0.0.1', null)).not.toThrow();
    expect(() => assertSafeExposure('::1', null)).not.toThrow();
  });

  it('对外监听但没配 token 时拒绝启动', () => {
    expect(() => assertSafeExposure('0.0.0.0', null)).toThrow(/ELASTIC_REMINDER_TOKEN/);
  });

  it('对外监听且配了 token 时放行', () => {
    expect(() => assertSafeExposure('0.0.0.0', TOKEN)).not.toThrow();
  });

  it('显式允许公开监听时放行（容器部署，靠 Tailscale 挡外网）', () => {
    expect(() => assertSafeExposure('0.0.0.0', null, true)).not.toThrow();
  });
});
