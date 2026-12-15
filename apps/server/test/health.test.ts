import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const DATE = '2026-12-11';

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

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GET /api/health', () => {
  it('返回 ok', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: 'ok' });
  });
});

describe('任务库', () => {
  it('空库返回空数组', async () => {
    const response = await fetch(`${baseUrl}/api/tasks`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([]);
  });

  it('新增任务后可在库里查到', async () => {
    const created = await post('/api/tasks', { title: '看书', kind: 'flexible', weight: 'light' });
    expect(created.status).toBe(201);
    const task = (await created.json()) as { id: string; status: string };
    expect(task.status).toBe('pool');

    const listed = await fetch(`${baseUrl}/api/tasks`);
    const tasks = (await listed.json()) as { id: string }[];
    expect(tasks.some((item) => item.id === task.id)).toBe(true);
  });

  it('参数不合法返回 400', async () => {
    const response = await post('/api/tasks', { kind: 'flexible' });
    expect(response.status).toBe(400);
  });

  it('未知任务返回 404', async () => {
    const response = await fetch(`${baseUrl}/api/tasks/missing`);
    expect(response.status).toBe(404);
  });
});

describe('每日主流程', () => {
  it('打开当天会抽取任务，关闭当天把未完成的放回库', async () => {
    await post('/api/tasks', { title: '写报告', kind: 'flexible', weight: 'light' });

    const opened = await post('/api/today/open', { date: DATE });
    expect(opened.status).toBe(200);
    const items = (await opened.json()) as { entry: { source: string } }[];
    expect(items.length).toBeGreaterThan(0);

    const closed = await post('/api/today/close', { date: DATE });
    expect(closed.status).toBe(200);
    const recycled = (await closed.json()) as { status: string }[];
    expect(recycled.every((task) => task.status === 'pool')).toBe(true);

    const today = await fetch(`${baseUrl}/api/today?date=${DATE}`);
    await expect(today.json()).resolves.toEqual([]);
  });
});

describe('回顾节点', () => {
  it('22:00 节点回收未完成条目且不补抽', async () => {
    await post('/api/tasks', { title: '晚间任务', kind: 'flexible', weight: 'light' });
    await post('/api/today/open', { date: DATE });

    const response = await post('/api/review/run', { node: '22:00', date: DATE });
    expect(response.status).toBe(200);
    const result = (await response.json()) as {
      ran: boolean;
      recycled: { status: string }[];
      drawn: unknown[];
    };
    expect(result.ran).toBe(true);
    expect(result.recycled.length).toBeGreaterThan(0);
    expect(result.recycled.every((task) => task.status === 'pool')).toBe(true);
    expect(result.drawn).toEqual([]);
  });

  it('非法节点返回 400', async () => {
    const response = await post('/api/review/run', { node: '12:30', date: DATE });
    expect(response.status).toBe(400);
  });
});

describe('周期覆盖与固定项降级（FR-34）', () => {
  it('覆盖当天周期后可读回', async () => {
    const response = await fetch(`${baseUrl}/api/day-context/${DATE}/cycle-override`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ override: 'weekend' }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ cycleOverride: 'weekend' });
  });

  it('固定项降级后进入弹性库', async () => {
    const created = await post('/api/routines', { title: '降级项', kind: 'routine', cycle: 'daily' });
    const routine = (await created.json()) as { id: string };

    const demoted = await post(`/api/routines/${routine.id}/demote`, {});
    expect(demoted.status).toBe(200);
    await expect(demoted.json()).resolves.toMatchObject({ kind: 'flexible', cycle: null, status: 'pool' });
  });

  it('今日固定项可隐藏', async () => {
    await post('/api/routines', { title: '隐藏项', kind: 'routine', cycle: 'daily' });
    await post('/api/routines/materialize', { date: DATE });
    const today = await fetch(`${baseUrl}/api/today?date=${DATE}`);
    const items = (await today.json()) as { entry: { id: string; source: string } }[];
    const routineEntries = items.filter((item) => item.entry.source === 'routine');
    expect(routineEntries.length).toBeGreaterThan(0);

    for (const item of routineEntries) {
      const skipped = await post(`/api/today/entries/${item.entry.id}/skip`, { date: DATE });
      expect(skipped.status).toBe(204);
    }

    const after = await fetch(`${baseUrl}/api/today?date=${DATE}`);
    const remaining = (await after.json()) as { entry: { source: string } }[];
    expect(remaining.some((item) => item.entry.source === 'routine')).toBe(false);
  });
});

describe('滞留治理（FR-60～FR-62）', () => {
  it('提醒与扫库接口可用', async () => {
    const remind = await fetch(`${baseUrl}/api/stale/remind`);
    expect(remind.status).toBe(200);
    await expect(remind.json()).resolves.toBeInstanceOf(Array);

    const sweep = await fetch(`${baseUrl}/api/stale/sweep`);
    expect(sweep.status).toBe(200);
    await expect(sweep.json()).resolves.toBeInstanceOf(Array);
  });
});

describe('统计复盘（FR-80）', () => {
  it('按周统计接口可用', async () => {
    const response = await fetch(`${baseUrl}/api/stats/weekly?from=2026-12-01&to=2026-12-31`);
    expect(response.status).toBe(200);
    const weeks = (await response.json()) as { weekStart: string; drawnCount: number; completedCount: number }[];
    expect(Array.isArray(weeks)).toBe(true);
    for (const week of weeks) {
      expect(week.weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('缺少日期参数返回 400', async () => {
    const response = await fetch(`${baseUrl}/api/stats/weekly`);
    expect(response.status).toBe(400);
  });
});

describe('数据导出（NFR-06）', () => {
  it('导出全部任务与今日计划', async () => {
    const response = await fetch(`${baseUrl}/api/export`);
    expect(response.status).toBe(200);
    const bundle = (await response.json()) as { version: number; tasks: unknown[]; dayPlans: unknown[] };
    expect(bundle.version).toBe(1);
    expect(bundle.tasks.length).toBeGreaterThan(0);
    expect(Array.isArray(bundle.dayPlans)).toBe(true);
  });
});

describe('时段推荐（FR-73 / FR-74）', () => {
  it('排布接口写入建议时段，可手动调整或忽略', async () => {
    const created = await post('/api/tasks', { title: '排布任务', kind: 'flexible', weight: 'heavy' });
    const task = (await created.json()) as { id: string };
    await post('/api/draw/specific', { date: DATE, taskId: task.id });

    const recommended = await post(`/api/schedule/${DATE}`, {});
    expect(recommended.status).toBe(200);
    const plan = (await recommended.json()) as { entries: { id: string; recommendedSlot: { start: string } | null }[] };
    const entry = plan.entries.find((item) => item.recommendedSlot !== null);
    expect(entry?.recommendedSlot?.start).toBe('09:00');

    const adjusted = await fetch(`${baseUrl}/api/today/entries/${entry?.id ?? ''}/slot`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date: DATE, slot: { start: '20:00', end: '21:00' } }),
    });
    expect(adjusted.status).toBe(200);
    await expect(adjusted.json()).resolves.toMatchObject({ start: '20:00', end: '21:00' });

    const ignored = await fetch(`${baseUrl}/api/today/entries/${entry?.id ?? ''}/slot`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date: DATE, slot: null }),
    });
    expect(ignored.status).toBe(200);
    await expect(ignored.json()).resolves.toBeNull();
  });

  it('非法时段返回 400', async () => {
    const today = await fetch(`${baseUrl}/api/today?date=${DATE}`);
    const items = (await today.json()) as { entry: { id: string } }[];
    const target = items[0]?.entry.id ?? '';
    const response = await fetch(`${baseUrl}/api/today/entries/${target}/slot`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date: DATE, slot: { start: '25:00', end: '26:00' } }),
    });
    expect(response.status).toBe(400);
  });
});

describe('冷冻区与库健康度（FR-63 / FR-81）', () => {
  it('冷冻后可解冻，健康度返回数量与占比', async () => {
    const frozen = await post('/api/stale/freeze', {});
    expect(frozen.status).toBe(200);
    const frozenTasks = (await frozen.json()) as { id: string; status: string }[];
    expect(Array.isArray(frozenTasks)).toBe(true);

    if (frozenTasks.length > 0) {
      const unfrozen = await post(`/api/stale/${frozenTasks[0]?.id ?? ''}/unfreeze`, {});
      expect(unfrozen.status).toBe(200);
      await expect(unfrozen.json()).resolves.toMatchObject({ status: 'pool' });
    }

    const health = await fetch(`${baseUrl}/api/stats/health`);
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({ totalCount: expect.any(Number), staleCount: expect.any(Number), staleRatio: expect.any(Number) });
  });

  it('解冻非冷冻任务返回 409', async () => {
    const created = await post('/api/tasks', { title: '正常任务', kind: 'flexible', weight: 'light' });
    const task = (await created.json()) as { id: string };

    const response = await post(`/api/stale/${task.id}/unfreeze`, {});
    expect(response.status).toBe(409);
  });
});

describe('固定项跳过次数（FR-34）', () => {
  it('隐藏后可按区间查到次数', async () => {
    const created = await post('/api/routines', { title: '跳过统计项', kind: 'routine', cycle: 'daily' });
    const routine = (await created.json()) as { id: string };
    await post('/api/routines/materialize', { date: DATE });
    const today = await fetch(`${baseUrl}/api/today?date=${DATE}`);
    const items = (await today.json()) as { entry: { id: string; source: string; taskId: string } }[];
    const entry = items.find((item) => item.entry.taskId === routine.id);
    if (entry === undefined) {
      throw new Error('固定项未投放');
    }
    await post(`/api/today/entries/${entry.entry.id}/skip`, { date: DATE });

    const response = await fetch(`${baseUrl}/api/routines/skips?from=${DATE}&to=${DATE}`);
    expect(response.status).toBe(200);
    const counts = (await response.json()) as { taskId: string; count: number }[];
    expect(counts.find((item) => item.taskId === routine.id)).toEqual({ taskId: routine.id, count: 1 });
  });

  it('缺少日期参数返回 400', async () => {
    const response = await fetch(`${baseUrl}/api/routines/skips`);
    expect(response.status).toBe(400);
  });
});

describe('收官后的固定项条目（旧页面打卡）', () => {
  it('收官后旧条目 id 仍可打卡，刷新不会重投', async () => {
    const date = '2026-12-20';
    const created = await post('/api/routines', {
      title: '收官固定项',
      kind: 'routine',
      cycle: 'daily',
    });
    const routine = (await created.json()) as { id: string };
    const opened = await fetch(`${baseUrl}/api/page/today?date=${date}`);
    expect(opened.status).toBe(200);
    const page = (await opened.json()) as {
      items: { task: { id: string }; entry: { id: string } }[];
    };
    const oldEntry = page.items.find((item) => item.task.id === routine.id)?.entry;
    expect(oldEntry).toBeDefined();

    const closed = await post('/api/review/run', { node: '22:00', date });
    expect(closed.status).toBe(200);
    const completed = await post(`/api/today/entries/${oldEntry?.id ?? ''}/complete`, { date });
    expect(completed.status).toBe(204);

    const reloaded = await fetch(`${baseUrl}/api/page/today?date=${date}`);
    const after = (await reloaded.json()) as {
      items: { task: { id: string } }[];
    };
    expect(after.items.some((item) => item.task.id === routine.id)).toBe(false);
  });
});
