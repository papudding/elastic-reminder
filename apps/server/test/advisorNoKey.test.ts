import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PromptCandidate } from '../src/ai/suggestionMap.js';
import type { Server } from 'node:http';

const DRAW_BODY = {
  date: '2026-12-11',
  count: 2,
  dayType: 'workday',
  busyBlocks: [],
  candidates: [
    { id: 'a', title: '写周报', weight: 'heavy', tags: ['work'], estimatedMinutes: 60, progress: 0 },
  ] satisfies PromptCandidate[],
};

let server: Server;
let baseUrl: string;
let resolveAdvisor: () => unknown;

beforeAll(async () => {
  delete process.env.DEEPSEEK_API_KEY;
  const { createContainer } = await import('../src/container.js');
  const { createApp } = await import('../src/app.js');
  const container = createContainer(':memory:');
  resolveAdvisor = () => container.resolveAdvisor();
  const app = createApp(container);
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

describe('服务端没配 DEEPSEEK_API_KEY', () => {
  it('取不到顾问，抽取一律走规则', () => {
    expect(resolveAdvisor()).toBeUndefined();
  });

  it('抽取接口返回 503 并说明是服务端没配', async () => {
    const response = await fetch(`${baseUrl}/api/advisor/draw`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(DRAW_BODY),
    });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining('DEEPSEEK_API_KEY'),
    });
  });

  it('状态接口说未配置', async () => {
    const response = await fetch(`${baseUrl}/api/advisor/status`);
    const status = (await response.json()) as { configured: boolean };

    expect(status.configured).toBe(false);
  });
});
