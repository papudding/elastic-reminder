import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const DATE = '2026-12-11';

const BODY = {
  date: DATE,
  count: 2,
  dayType: 'workday',
  busyBlocks: [{ id: 'b1', start: '09:00', end: '10:00', label: '晨会' }],
  candidates: [
    { id: 'a', title: '写周报', weight: 'heavy' as const, tags: ['work'], estimatedMinutes: 60, progress: 0 },
    { id: 'b', title: '回邮件', weight: 'light' as const, tags: ['work'], estimatedMinutes: 15, progress: 20 },
  ],
};

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp(createContainer(':memory:'));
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

async function post(body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/advisor/draw`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/advisor/draw', () => {
  it('没有候选时直接返回空建议，不调用模型', async () => {
    const response = await post({ ...BODY, candidates: [] });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ suggestions: [] });
  });

  it('参数不合法返回 400', async () => {
    expect((await post({ ...BODY, count: 0 })).status).toBe(400);
    expect((await post({ ...BODY, date: '2026/12/11' })).status).toBe(400);
    expect((await post({ ...BODY, dayType: 'holiday' })).status).toBe(400);
    expect(
      (await post({ ...BODY, candidates: [{ id: 'a', title: '', weight: 'light', tags: [], estimatedMinutes: null, progress: 0 }] })).status,
    ).toBe(400);
  });

  it('候选超过上限返回 400', async () => {
    const candidates = Array.from({ length: 51 }, (_, index) => ({
      id: `t-${index}`,
      title: `任务 ${index}`,
      weight: 'light',
      tags: [],
      estimatedMinutes: null,
      progress: 0,
    }));

    expect((await post({ ...BODY, candidates })).status).toBe(400);
  });

  it.skipIf(process.env.DEEPSEEK_API_KEY !== undefined)('未配置 key 时返回 503', async () => {
    const response = await post(BODY);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: expect.any(String) });
  });
});

describe('DeepSeekAdvisor.recommendFromCandidates', () => {
  it('服务不可达时抛错，交由调用方退回规则', async () => {
    const { DeepSeekAdvisor } = await import('../src/ai/deepSeekAdvisor.js');
    const { defaultDayContext } = await import('@elastic-reminder/domain');
    const advisor = new DeepSeekAdvisor({
      apiKey: 'obviously-invalid',
      model: 'deepseek-flash',
      baseURL: 'http://127.0.0.1:9/v1',
    });

    await expect(
      advisor.recommendFromCandidates({
        date: DATE,
        candidates: BODY.candidates,
        context: defaultDayContext(DATE),
        count: 2,
      }),
    ).rejects.toThrow();
  }, 30000);
});

describe('POST /api/advisor/draw 的 history 参数', () => {
  const HISTORY = {
    from: '2026-12-05',
    to: '2026-12-11',
    drawnCount: 5,
    completedCount: 3,
    byWeight: {
      light: { drawn: 2, completed: 2 },
      medium: { drawn: 1, completed: 1 },
      heavy: { drawn: 2, completed: 0 },
    },
    manualTitles: [],
    carryOverTitles: [],
  };

  it('history 结构不合法返回 400', async () => {
    expect((await post({ ...BODY, history: { ...HISTORY, drawnCount: -1 } })).status).toBe(400);
    expect((await post({ ...BODY, history: { ...HISTORY, byWeight: { light: {} } } })).status).toBe(400);
    expect((await post({ ...BODY, history: { ...HISTORY, from: '2026-13-01' } })).status).toBe(400);
  });

  it.skipIf(process.env.DEEPSEEK_API_KEY !== undefined)('history 合法时照常走到未配置 key 的 503', async () => {
    expect((await post({ ...BODY, history: HISTORY })).status).toBe(503);
  });
});

describe('POST /api/advisor/draw 的 rhythm 参数', () => {
  const HINT = {
    weekday: 3,
    weekdayLabel: '周三',
    period: 'afternoon',
    periodLabel: '下午',
    tag: 'work',
    tagLabel: '工作',
    drawn: 5,
    completed: 1,
    rate: 0.2,
  };

  it('rhythm 结构不合法返回 400', async () => {
    expect((await post({ ...BODY, rhythm: [{ ...HINT, weekday: 9 }] })).status).toBe(400);
    expect((await post({ ...BODY, rhythm: [{ ...HINT, rate: 2 }] })).status).toBe(400);
    expect((await post({ ...BODY, rhythm: [{ ...HINT, period: 'night' }] })).status).toBe(400);
  });

  it.skipIf(process.env.DEEPSEEK_API_KEY !== undefined)('rhythm 合法时照常走到未配置 key 的 503', async () => {
    expect((await post({ ...BODY, rhythm: [HINT] })).status).toBe(503);
  });
});
