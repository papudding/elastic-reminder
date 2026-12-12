import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';
import { ackToken } from '../src/ack/token.js';

const SECRET = 'test-secret';
let server: Server;
let baseUrl: string;
let container: ReturnType<typeof createContainer>;

beforeAll(async () => {
  container = createContainer(':memory:');
  const app = createApp(container, { ack: { store: container.acks, secret: SECRET } });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe('固定项确认（接口与提醒链接）', () => {
  it('列出当天确认状态', async () => {
    container.acks.create({ entryId: 'e-list', date: '2026-12-12', taskId: 't1' });

    const response = await fetch(`${baseUrl}/api/ack?date=2026-12-12`);
    const records = (await response.json()) as { entryId: string; status: string }[];

    expect(response.status).toBe(200);
    expect(records).toEqual([expect.objectContaining({ entryId: 'e-list', status: 'pending' })]);
  });

  it('页面上点确认开始', async () => {
    container.acks.create({ entryId: 'e-confirm', date: '2026-12-12', taskId: 't1' });

    const response = await fetch(`${baseUrl}/api/ack/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-12', entryId: 'e-confirm' }),
    });
    const record = (await response.json()) as { status: string };

    expect(response.status).toBe(200);
    expect(record.status).toBe('confirmed');
  });

  it('提醒链接点开即确认，并回一页结果', async () => {
    container.acks.create({ entryId: 'e-link', date: '2026-12-12', taskId: 't1' });
    const token = ackToken(SECRET, '2026-12-12', 'e-link');

    const response = await fetch(`${baseUrl}/ack/2026-12-12/e-link?t=${token}`);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('已确认开始');
    expect(container.acks.get('e-link')?.status).toBe('confirmed');
  });

  it('重复点开只提示已确认', async () => {
    container.acks.create({ entryId: 'e-twice', date: '2026-12-12', taskId: 't1' });
    const token = ackToken(SECRET, '2026-12-12', 'e-twice');
    await fetch(`${baseUrl}/ack/2026-12-12/e-twice?t=${token}`);

    const again = await fetch(`${baseUrl}/ack/2026-12-12/e-twice?t=${token}`);

    expect(await again.text()).toContain('已经确认过了');
  });

  it('签名不对的链接直接拒绝', async () => {
    container.acks.create({ entryId: 'e-bad', date: '2026-12-12', taskId: 't1' });

    const response = await fetch(`${baseUrl}/ack/2026-12-12/e-bad?t=deadbeef`);

    expect(response.status).toBe(400);
    expect(await response.text()).toContain('链接无效');
    expect(container.acks.get('e-bad')?.status).toBe('pending');
  });

  it('已放弃的条目点开只说明这轮没开始', async () => {
    const record = container.acks.create({ entryId: 'e-give', date: '2026-12-12', taskId: 't1' });
    container.acks.abandon(record.entryId, '2026-12-12T10:15:00.000Z');
    const token = ackToken(SECRET, '2026-12-12', 'e-give');

    const response = await fetch(`${baseUrl}/ack/2026-12-12/e-give?t=${token}`);

    expect(await response.text()).toContain('这轮已经算没开始了');
  });

  it('缺 entryId 的确认请求报 400', async () => {
    const response = await fetch(`${baseUrl}/api/ack/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-12' }),
    });

    expect(response.status).toBe(400);
  });
});

describe('确认页的深链', () => {
  it('配了站点地址就给出「去今日清单」链接', async () => {
    const local = createContainer(':memory:');
    const app = createApp(local, {
      ack: { store: local.acks, secret: SECRET, publicUrl: 'http://example.test:8790' },
    });
    const own = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const port = (own.address() as AddressInfo).port;
    local.acks.create({ entryId: 'entry-x', date: '2026-12-13', taskId: 'task-x' });
    const token = ackToken(SECRET, '2026-12-13', 'entry-x');
    const html = await (await fetch(`http://127.0.0.1:${port}/ack/2026-12-13/entry-x?t=${token}`)).text();
    expect(html).toContain('http://example.test:8790/?focus=entry-x');
    await new Promise<void>((resolve) => own.close(() => resolve()));
  });
});
