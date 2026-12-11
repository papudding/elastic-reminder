import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DeepSeekAdvisor } from '../src/ai/deepSeekAdvisor.js';
import type { PromptCandidate } from '../src/ai/suggestionMap.js';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';
import type { DrawAdvisor } from '../src/advisor.js';
import type { DrawSuggestion, TaskIntent } from '@elastic-reminder/domain';

const seenKeys: (string | null)[] = [];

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
  const container = createContainer(':memory:', {
    resolveAdvisor: (apiKey) => {
      seenKeys.push(apiKey);
      return apiKey === null ? undefined : fakeAdvisor;
    },
  });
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

async function post(path: string, body: unknown, key: string | null): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key !== null) {
    headers['x-deepseek-key'] = key;
  }
  return fetch(`${baseUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
}

describe('页面配置 DeepSeek key', () => {
  it('抽取接口把请求带的 key 传给顾问', async () => {
    const response = await post('/api/advisor/draw', DRAW_BODY, 'sk-from-page');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      suggestions: [{ taskId: 'a', reason: '就它', recommendedSlot: null }],
    });
    expect(seenKeys).toContain('sk-from-page');
  });

  it('解析接口同样接受页面带来的 key', async () => {
    const response = await post(
      '/api/advisor/parse',
      { text: '加个任务', tasks: [{ id: 'a', title: '写周报', kind: 'flexible', status: 'pool' }] },
      'sk-parse',
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      intents: [{ action: 'create', taskId: null, title: '假意图', requiresConfirmation: false }],
    });
    expect(seenKeys).toContain('sk-parse');
  });

  it('没带 key 且服务端也没配时返回 503', async () => {
    const response = await post('/api/advisor/draw', DRAW_BODY, null);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: expect.any(String) });
  });

  it('状态接口说明可以接受页面 key', async () => {
    const response = await fetch(`${baseUrl}/api/advisor/status`);
    const status = (await response.json()) as { configured: boolean; acceptsRequestKey: boolean };

    expect(status.acceptsRequestKey).toBe(true);
    expect(typeof status.configured).toBe('boolean');
  });
});

describe('顾问调用失败时', () => {
  it('返回 502 并带上原因，不再落到 500', async () => {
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
    const { createApp: app } = await import('../src/app.js');
    const server = app(container).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('顾问实例按 key 复用', () => {
  it('同一个 key 复用实例，不同 key 各建一个', () => {
    const created: string[] = [];
    const container = createContainer(':memory:', {
      newAdvisor: (apiKey) => {
        created.push(apiKey);
        return new DeepSeekAdvisor({ apiKey, model: 'deepseek-flash' });
      },
    });

    const first = container.resolveAdvisor('sk-1');
    const again = container.resolveAdvisor('sk-1');
    const other = container.resolveAdvisor('sk-2');

    expect(first).toBe(again);
    expect(other).not.toBe(first);
    expect(created).toEqual(['sk-1', 'sk-2']);
    container.db.close();
  });

  it.skipIf(process.env.DEEPSEEK_API_KEY !== undefined)('页面没填且环境变量也没配时返回 undefined', () => {
    const container = createContainer(':memory:');

    expect(container.resolveAdvisor(null)).toBeUndefined();
    container.db.close();
  });
});
