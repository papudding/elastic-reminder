import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const DATE = '2026-12-11';
const NEXT_DATE = '2026-12-12';

const ENTRY = {
  id: 'entry-1',
  date: DATE,
  taskId: 'day-plan-task',
  source: 'manual',
  order: 0,
  createdAt: '2026-12-11T01:00:00.000Z',
};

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

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function makeTask(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'task-1',
    parentId: null,
    title: '写周报',
    note: '',
    kind: 'flexible',
    tags: ['工作'],
    weight: 'light',
    cycle: null,
    cycleWeekday: null,
    progress: 0,
    estimatedMinutes: null,
    lastRejectedAt: null,
    lastTouchedAt: '2026-12-11T01:00:00.000Z',
    status: 'pool',
    order: 0,
    createdAt: '2026-12-11T01:00:00.000Z',
    updatedAt: '2026-12-11T01:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

describe('存储直通接口', () => {
  it('任务 CRUD 与筛选', async () => {
    const created = await send('POST', '/api/repos/tasks', makeTask());
    expect(created.status).toBe(201);

    const listed = await send('GET', '/api/repos/tasks?status=pool&tag=%E5%B7%A5%E4%BD%9C');
    const tasks = (await listed.json()) as { id: string }[];
    expect(tasks.map((task) => task.id)).toEqual(['task-1']);

    const one = await send('GET', '/api/repos/tasks/task-1');
    expect((await one.json()) as { title: string }).toMatchObject({ title: '写周报' });

    const updated = await send('PUT', '/api/repos/tasks/task-1', makeTask({ title: '写周报 v2' }));
    expect(updated.status).toBe(200);
    const again = await send('GET', '/api/repos/tasks/task-1');
    expect((await again.json()) as { title: string }).toMatchObject({ title: '写周报 v2' });

    const removed = await send('DELETE', '/api/repos/tasks/task-1');
    expect(removed.status).toBe(204);
    expect((await send('GET', '/api/repos/tasks/task-1')).status).toBe(404);
  });

  it('按 id 批量取任务，缺的跳过', async () => {
    await send('POST', '/api/repos/tasks', makeTask({ id: 'batch-1', title: '甲' }));
    await send('POST', '/api/repos/tasks', makeTask({ id: 'batch-2', title: '乙' }));

    const res = await send('GET', '/api/repos/tasks?ids=batch-1,batch-2,missing');
    const tasks = (await res.json()) as { id: string; title: string }[];

    expect(tasks.map((task) => task.id).sort()).toEqual(['batch-1', 'batch-2']);
    expect(await (await send('GET', '/api/repos/tasks?ids=')).json()).toHaveLength(0);

    await send('DELETE', '/api/repos/tasks/batch-1');
    await send('DELETE', '/api/repos/tasks/batch-2');
  });

  it('删主任务时子任务与今日项一起清掉', async () => {
    await send('POST', '/api/repos/tasks', makeTask({ id: 'parent' }));
    await send('POST', '/api/repos/tasks', makeTask({ id: 'child', parentId: 'parent' }));
    await send('PUT', `/api/repos/day-plans/${DATE}`, {
      date: DATE,
      entries: [{ ...ENTRY, taskId: 'child' }],
    });

    await send('DELETE', '/api/repos/tasks/parent');

    const plan = (await (await send('GET', `/api/repos/day-plans/${DATE}`)).json()) as {
      entries: unknown[];
    };
    expect(plan.entries).toHaveLength(0);
    const children = (await (await send('GET', '/api/repos/tasks?parentId=parent')).json()) as unknown[];
    expect(children).toHaveLength(0);
  });

  it('每日计划按日期读写与区间列出', async () => {
    await send('POST', '/api/repos/tasks', makeTask({ id: 'day-plan-task' }));
    const empty = (await (await send('GET', `/api/repos/day-plans/${DATE}`)).json()) as {
      date: string;
      entries: unknown[];
    };
    expect(empty).toEqual({ date: DATE, entries: [] });

    const put = await send('PUT', `/api/repos/day-plans/${DATE}`, { date: DATE, entries: [ENTRY] });
    expect(put.status).toBe(204);

    const range = (await (
      await send('GET', `/api/repos/day-plans?from=${DATE}&to=${DATE}`)
    ).json()) as { date: string }[];
    expect(range.map((plan) => plan.date)).toEqual([DATE]);
  });

  it('日上下文与设置', async () => {
    const missing = await send('GET', `/api/repos/day-contexts/${NEXT_DATE}`);
    expect(await missing.json()).toBeNull();

    const context = {
      date: NEXT_DATE,
      dayType: 'workday',
      busyBlocks: [{ id: 'busy-1', start: '18:00', end: '22:00', label: '接娃' }],
      cycleOverride: null,
    };
    expect((await send('PUT', `/api/repos/day-contexts/${NEXT_DATE}`, context)).status).toBe(204);
    const stored = (await (await send('GET', `/api/repos/day-contexts/${NEXT_DATE}`)).json()) as {
      busyBlocks: { label: string }[];
    };
    expect(stored.busyBlocks.map((block) => block.label)).toEqual(['接娃']);

    const defaults = (await (await send('GET', '/api/repos/settings')).json()) as {
      drawCountMin: number;
    };
    expect(defaults.drawCountMin).toBeGreaterThan(0);
    const saved = (await send('PUT', '/api/repos/settings', { ...defaults, drawCountMin: 4 })).status;
    expect(saved).toBe(204);
    const updated = (await (await send('GET', '/api/repos/settings')).json()) as {
      drawCountMin: number;
    };
    expect(updated.drawCountMin).toBe(4);
  });

  it('拒绝与路径不一致的写入', async () => {
    const wrongId = await send('PUT', '/api/repos/tasks/other', makeTask({ id: 'task-2' }));
    expect(wrongId.status).toBe(400);
    const wrongDate = await send('PUT', `/api/repos/day-plans/${DATE}`, {
      date: '2026-12-12',
      entries: [],
    });
    expect(wrongDate.status).toBe(400);
  });
});
