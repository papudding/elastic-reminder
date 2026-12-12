import { describe, expect, it } from 'vitest';
import {
  HttpDayContextRepository,
  HttpDayPlanRepository,
  HttpSettingsRepository,
  HttpTaskRepository,
} from '../src/data/httpRepositories';
import { createHttpClient, HttpError } from '../src/data/httpClient';

interface Call {
  url: string;
  method: string;
  body?: unknown;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeClient(handler: (call: Call) => Response) {
  const calls: Call[] = [];
  const request = createHttpClient({
    fetchImpl: (async (url: string, init: RequestInit = {}) => {
      const call: Call = {
        url,
        method: init.method ?? 'GET',
        body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
      };
      calls.push(call);
      return handler(call);
    }) as typeof fetch,
  });
  return { request, calls };
}

describe('HTTP 仓库（存储搬到服务端后）', () => {
  it('列任务时把筛选条件写进查询串', async () => {
    const { request, calls } = makeClient(() => jsonResponse([]));
    const repo = new HttpTaskRepository(request);

    await repo.list({ status: ['pool', 'today'], tag: '工作', parentId: null });

    expect(calls[0]?.url).toBe('/api/repos/tasks?status=pool%2Ctoday&tag=%E5%B7%A5%E4%BD%9C&parentId=null');
  });

  it('任务 404 读成 null，其余错误照抛', async () => {
    const missing = makeClient(() => jsonResponse({ error: '任务不存在' }, 404));
    await expect(new HttpTaskRepository(missing.request).get('x')).resolves.toBeNull();

    const boom = makeClient(() => jsonResponse({ error: '炸了' }, 500));
    await expect(new HttpTaskRepository(boom.request).get('x')).rejects.toThrow('炸了');
    await expect(new HttpTaskRepository(boom.request).remove('x')).rejects.toBeInstanceOf(HttpError);
  });

  it('写任务用 POST / PUT，删除用 DELETE 且不吃 204 响应体', async () => {
    const { request, calls } = makeClient((call) =>
      call.method === 'DELETE' ? new Response(null, { status: 204 }) : jsonResponse({ ok: true }),
    );
    const repo = new HttpTaskRepository(request);
    const task = { id: 'a b', title: '写周报' };

    await repo.insert(task as never);
    await repo.update(task as never);
    await repo.remove('a b');

    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['POST', '/api/repos/tasks'],
      ['PUT', '/api/repos/tasks/a%20b'],
      ['DELETE', '/api/repos/tasks/a%20b'],
    ]);
    expect(calls[0]?.body).toMatchObject({ title: '写周报' });
  });

  it('每日计划、日上下文与设置走各自的路径', async () => {
    const { request, calls } = makeClient(() => jsonResponse({}));
    await new HttpDayPlanRepository(request).save({ date: '2026-12-11', entries: [] });
    await new HttpDayPlanRepository(request).listRange('2026-12-01', '2026-12-07');
    await new HttpDayContextRepository(request).save({
      date: '2026-12-11',
      dayType: 'workday',
      busyBlocks: [],
      cycleOverride: null,
    });
    await new HttpSettingsRepository(request).get();

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'PUT /api/repos/day-plans/2026-12-11',
      'GET /api/repos/day-plans?from=2026-12-01&to=2026-12-07',
      'PUT /api/repos/day-contexts/2026-12-11',
      'GET /api/repos/settings',
    ]);
  });
});
