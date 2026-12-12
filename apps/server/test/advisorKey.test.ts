import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PromptCandidate } from '../src/ai/suggestionMap.js';
import type { DrawAdvisor } from '../src/advisor.js';
import type { DrawSuggestion, TaskIntent } from '@elastic-reminder/domain';

const ENV_KEY = 'sk-env-only';
const SEE = { calls: 0 };

const fakeAdvisor: DrawAdvisor = {
  async recommendFromCandidates(): Promise<DrawSuggestion[]> {
    return [{ taskId: 'a', reason: '就它', recommendedSlot: null }];
  },
  async parseInstruction(): Promise<TaskIntent[]> {
    return [{ action: 'create', taskId: null, title: '假意图', requiresConfirmation: false }];
  },
};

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

beforeAll(async () => {
  process.env.DEEPSEEK_API_KEY = ENV_KEY;
  const { createContainer } = await import('../src/container.js');
  const { createApp } = await import('../src/app.js');
  const container = createContainer(':memory:', {
    resolveAdvisor: () => {
      SEE.calls += 1;
      return fakeAdvisor;
    },
  });
  const app = createApp(container);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  delete process.env.DEEPSEEK_API_KEY;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe('DeepSeek key 只认服务端环境变量', () => {
  it('服务端配了 DEEPSEEK_API_KEY 就建一个顾问实例', async () => {
    const { createContainer } = await import('../src/container.js');
    const container = createContainer(':memory:');
    try {
      expect(container.advisor).toBeDefined();
      expect(container.resolveAdvisor()).toBe(container.advisor);
      expect(container.resolveAdvisor()).toBe(container.resolveAdvisor());
    } finally {
      container.db.close();
    }
  });

  it('请求头里带 x-deepseek-key 也不会被采用', async () => {
    const before = SEE.calls;
    const response = await fetch(`${baseUrl}/api/advisor/draw`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-deepseek-key': 'sk-from-page' },
      body: JSON.stringify(DRAW_BODY),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      suggestions: [{ taskId: 'a', reason: '就它', recommendedSlot: null }],
    });
    expect(SEE.calls).toBe(before + 1);
  });

  it('指令解析同样只用服务端顾问', async () => {
    const response = await fetch(`${baseUrl}/api/advisor/parse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-deepseek-key': 'sk-parse' },
      body: JSON.stringify({ text: '加个任务', tasks: [{ id: 'a', title: '写周报', kind: 'flexible', status: 'pool' }] }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ intents: expect.any(Array) });
  });

  it('状态接口说明不再接受页面 key', async () => {
    const response = await fetch(`${baseUrl}/api/advisor/status`);
    const status = (await response.json()) as { configured: boolean; acceptsRequestKey: boolean };

    expect(status.acceptsRequestKey).toBe(false);
    expect(status.configured).toBe(true);
  });
});

describe('顾问调用失败时', () => {
  it('返回 502 并带上原因，不再落到 500', async () => {
    const { createContainer } = await import('../src/container.js');
    const { createApp } = await import('../src/app.js');
    const container = createContainer(':memory:', {
      resolveAdvisor: () => ({
        async recommendFromCandidates() {
          throw new Error('Invalid API key');
        },
        async parseInstruction() {
          throw new Error('Invalid API key');
        },
      }),
    });
    const app = createApp(container).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => app.once('listening', () => resolve()));
    const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
    try {
      const draw = await fetch(`${url}/api/advisor/draw`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(DRAW_BODY),
      });
      const parse = await fetch(`${url}/api/advisor/parse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: '加个任务', tasks: [{ id: 'a', title: '写周报', kind: 'flexible', status: 'pool' }] }),
      });

      expect(draw.status).toBe(502);
      await expect(draw.json()).resolves.toMatchObject({ error: expect.stringContaining('Invalid API key') });
      expect(parse.status).toBe(502);
    } finally {
      app.closeAllConnections();
      await new Promise<void>((resolve) => app.close(() => resolve()));
      container.db.close();
    }
  });
});
