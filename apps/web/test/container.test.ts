import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TodayEntry } from '@elastic-reminder/domain';
import { createContainer } from '../src/data/container';
import type { HttpRequest } from '../src/data/httpClient';
import { openLocalDatabase } from '../src/data/indexedDb/database';
import { IndexedDbDayPlanRepository } from '../src/data/indexedDb/repositories';
import { createFakeServer, type FakeServer } from './fakeServer';

let server: FakeServer;
/** 页面容器现在只认服务端接口，测试用一个内存实现顶上。 */
const newContainer = () => createContainer({ request: server.request });

beforeAll(async () => {
  // 只冻结 Date：这个文件的“今天”是 2026-12-20，过了 22:00 空档收窄会抽不出任务。
  vi.useFakeTimers({ now: new Date('2026-12-20T10:30:00+08:00'), toFake: ['Date'] });
  server = await createFakeServer();
});

afterAll(() => {
  vi.useRealTimers();
});

describe('本地容器（IndexedDB）', () => {
  it('加任务 → 抽取 → 改进度 → 完成归档', async () => {
    const container = await newContainer();
    const task = await container.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });

    const items = await container.dailyFlow.openDay('2026-12-11');
    expect(items).toHaveLength(1);
    expect(items[0]?.entry.source).toBe('draw');

    await container.taskPool.setProgress(task.id, 100);
    await container.today.completeEntry('2026-12-11', items[0]?.entry.id ?? '');

    expect((await container.taskPool.getTask(task.id)).status).toBe('archived');
    expect(await container.today.getToday('2026-12-11')).toHaveLength(0);
  });

  it('未完成的带进度回库', async () => {
    const container = await newContainer();
    const task = await container.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    await container.dailyFlow.openDay('2026-12-12');
    await container.taskPool.setProgress(task.id, 40);

    const recycled = await container.dailyFlow.closeDay('2026-12-12');

    expect(recycled.map((item) => item.id)).toContain(task.id);
    expect((await container.taskPool.getTask(task.id)).progress).toBe(40);
    expect((await container.taskPool.getTask(task.id)).status).toBe('pool');
  });

  it('固定项按周期投放，删除后连带清掉今日条目', async () => {
    const container = await newContainer();
    const routine = await container.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });

    const plan = await container.routines.materializeForDate('2026-12-13');
    expect(plan.entries).toHaveLength(1);

    await container.routines.deleteRoutine(routine.id);

    expect((await container.routines.materializeForDate('2026-12-13')).entries).toHaveLength(0);
    const remaining = await container.taskPool.listPool();
    expect(remaining.some((task) => task.id === routine.id)).toBe(false);
  });

  it('删除主任务连带删除子任务', async () => {
    const container = await newContainer();
    const parent = await container.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const subtask = await container.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });

    await container.taskPool.deleteTask(parent.id);

    const remaining = await container.taskPool.listPool();
    expect(remaining.some((task) => task.id === parent.id)).toBe(false);
    expect(remaining.some((task) => task.id === subtask.id)).toBe(false);
  });

  it('任务库按标签筛选', async () => {
    const container = await newContainer();
    await container.taskPool.createTask({ title: '写周报', kind: 'flexible', tags: ['work'] });

    const work = await container.taskPool.listPool({ tag: 'work' });

    expect(work.some((task) => task.title === '写周报')).toBe(true);
  });

  it('设置写入后可读回', async () => {
    const container = await newContainer();

    await container.settings.updateSettings({ drawGranularity: 'subtask', drawCountMin: 3 });

    const settings = await container.settings.getSettings();
    expect(settings.drawGranularity).toBe('subtask');
    expect(settings.drawCountMin).toBe(3);
  });

  it('22:00 回顾节点把未完成任务留库（无通知环境不报错）', async () => {
    const container = await newContainer();
    await container.settings.updateSettings({ drawGranularity: 'parent' });
    const task = await container.taskPool.createTask({ title: '晚间任务', kind: 'flexible', weight: 'light' });
    await container.dailyFlow.openDay('2026-12-14');

    const result = await container.reviewNode.runNode('22:00', '2026-12-14');

    expect(result.ran).toBe(true);
    expect(result.recycled.map((item) => item.id)).toContain(task.id);
    expect(result.drawn).toHaveLength(0);
    expect((await container.taskPool.getTask(task.id)).status).toBe('pool');
  });

  it('滞留提醒按最后触动时间识别（FR-61）', async () => {
    const container = await newContainer();
    const task = await container.taskPool.createTask({ title: '老任务', kind: 'flexible' });
    const stored = await server.tasks.get(task.id);
    if (stored === null) {
      throw new Error('任务未写入');
    }
    await server.tasks.update({ ...stored, lastTouchedAt: '2020-01-01T00:00:00.000Z' });

    const candidates = await container.stale.listRemindCandidates();

    expect(candidates.map((item) => item.id)).toContain(task.id);
  });

  it('按周统计抽取与完成（FR-80）', async () => {
    const container = await newContainer();
    const task = await container.taskPool.createTask({ title: '统计任务', kind: 'flexible', weight: 'light' });
    const entry = await container.draw.drawSpecific('2026-12-15', task.id);
    await container.taskPool.setProgress(task.id, 100);
    await container.today.completeEntry('2026-12-15', entry.id);

    const weeks = await container.stats.weeklyCompletion('2026-12-14', '2026-12-20');

    const week = weeks.find((item) => item.weekStart === '2026-12-14');
    expect(week?.completedCount).toBeGreaterThanOrEqual(1);
  });
});

describe('并发写入', () => {
  it('抽取与回收并发时今日列表与任务状态保持一致', async () => {
    const container = await newContainer();
    await container.settings.updateSettings({ drawGranularity: 'parent' });
    for (const title of ['并发一', '并发二', '并发三', '并发四']) {
      await container.taskPool.createTask({ title, kind: 'flexible' });
    }
    const date = '2026-12-16';
    await container.draw.draw(date);

    await Promise.all([container.draw.draw(date), container.today.recycleUnfinished(date)]);

    const tasks = await container.taskPool.listPool();
    const todayIds = tasks.filter((task) => task.status === 'today').map((task) => task.id).sort();
    const entryIds = (await container.today.getToday(date)).map((item) => item.task.id).sort();
    expect(entryIds).toEqual(todayIds);
  });
});

describe('数据导出', () => {
  it('导出包含全部任务与每日计划（NFR-06）', async () => {
    const container = await newContainer();
    const task = await container.taskPool.createTask({ title: '导出任务', kind: 'flexible', weight: 'light' });
    await container.draw.drawSpecific('2026-12-17', task.id);

    const bundle = await container.exportService.exportAll();

    expect(bundle.version).toBe(1);
    expect(bundle.tasks.some((item) => item.id === task.id)).toBe(true);
    expect(bundle.dayPlans.some((plan) => plan.date === '2026-12-17')).toBe(true);
  });
});

describe('AI 引擎接线', () => {
  it('AI 服务不可用时退回规则抽取并说明原因', async () => {
    const container = await newContainer();
    await container.settings.updateSettings({ drawEngine: 'ai' });
    await container.taskPool.createTask({ title: '退回规则的任务', kind: 'flexible', weight: 'light' });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    try {
      const result = await container.draw.draw('2026-12-19');

      expect(result.entries.length).toBeGreaterThan(0);
      expect(result.reasons.fallback).toBe('AI 推荐不可用，已按基础规则抽取');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('AI 建议可用时落库并带上理由', async () => {
    const container = await newContainer();
    await container.settings.updateSettings({ drawEngine: 'ai' });
    const task = await container.taskPool.createTask({ title: 'AI 选中的任务', kind: 'flexible', weight: 'light' });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          suggestions: [{ taskId: task.id, reason: '上午精力最好', recommendedSlot: null }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as typeof fetch;
    try {
      const result = await container.draw.draw('2026-12-20');

      expect(result.entries.map((entry) => entry.taskId)).toContain(task.id);
      expect(result.entries[0]?.aiReason).toBe('上午精力最好');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('自然语言加任务（FR-75）', () => {
  it('解析后确认执行才落库，删除未确认时拒绝', async () => {
    const container = await newContainer();
    const target = await container.taskPool.createTask({ title: '读厚书', kind: 'flexible' });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          intents: [
            { action: 'create', taskId: null, title: '下班跑步', requiresConfirmation: false },
            { action: 'delete', taskId: target.id, title: '读厚书', requiresConfirmation: true },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as typeof fetch;
    try {
      const intents = await container.naturalLanguage.interpret('加个下班跑步，把那本厚书删了');
      expect(intents).toHaveLength(2);

      await expect(container.naturalLanguage.apply(intents, false)).rejects.toThrow();

      await container.naturalLanguage.apply(intents, true);
      const titles = (await container.taskPool.listPool()).map((task) => task.title);
      expect(titles).toContain('下班跑步');
      expect(titles).not.toContain('读厚书');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('数据导入（NFR-06）', () => {
  it('导入新任务，非法版本与结构被拒绝', async () => {
    const container = await newContainer();
    const bundle = {
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tasks: [
        {
          id: 'imported-task',
          parentId: null,
          title: '导入的任务',
          note: '',
          kind: 'flexible',
          tags: [],
          weight: 'light',
          progress: 0,
          status: 'pool',
          cycle: null,
          estimatedMinutes: null,
          order: 0,
          lastTouchedAt: '2026-12-01T00:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          archivedAt: null,
        },
      ],
      dayPlans: [],
    };

    const result = await container.importService.importBundle(bundle);

    expect(result).toEqual({ tasks: 1, dayPlans: 0, dayContexts: 0, settings: false });
    expect((await container.taskPool.getTask('imported-task')).title).toBe('导入的任务');
    await expect(container.importService.importBundle({ ...bundle, version: 2 })).rejects.toThrow();
    await expect(container.importService.importBundle({ version: 1, tasks: [{ id: 'x' }] })).rejects.toThrow();
  });
});

describe('本地读取兼容性', () => {  it('旧记录缺 aiReason 等后加字段时读回默认值', async () => {
    const container = await newContainer();
    const task = await container.taskPool.createTask({ title: '老条目任务', kind: 'flexible', weight: 'light' });
    const db = await openLocalDatabase();
    // 故意写成缺字段的旧记录：库里的 TodayEntry 类型是全字段，这里按老版本数据结构断言。
    await db.put('todayEntries', {
      id: 'legacy-entry',
      date: '2026-12-18',
      taskId: task.id,
      source: 'draw',
      order: 0,
      recommendedSlot: null,
      completedAt: null,
      createdAt: '2026-12-18T00:00:00.000Z',
    } as unknown as TodayEntry);

    // 迁移导出仍走这个仓库，读旧记录时要按 schema 补默认值。
    const plan = await new IndexedDbDayPlanRepository(db).get('2026-12-18');

    expect(plan.entries[0]?.aiReason).toBe('');
    expect(plan.entries[0]?.slotIgnored).toBe(false);
  });
});

describe('AI 抽取请求带近期完成情况（FR-70）', () => {
  it('请求体里带上 7 天窗口的历史摘要', async () => {
    const container = await newContainer();
    await container.settings.updateSettings({ drawEngine: 'ai' });
    await container.taskPool.createTask({ title: '历史任务', kind: 'flexible', weight: 'light' });

    const bodies: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
    }) as typeof fetch;
    try {
      await container.draw.draw('2026-12-22');

      const body = JSON.parse(bodies[0] ?? '{}') as { history?: { from: string; to: string } };
      expect(body.history).toMatchObject({ from: '2026-12-16', to: '2026-12-22' });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('导出与导入覆盖设置与日上下文', () => {
  it('导出带上设置与日上下文，导入能恢复', async () => {
    const container = await newContainer();
    await container.settings.updateSettings({ drawCountMax: 4 });
    await container.dayContext.setDayType('2026-12-23', 'weekend');
    await container.dayContext.addBusyBlock('2026-12-23', { start: '09:00', end: '10:00', label: '晨会' });

    const bundle = await container.exportService.exportAll();

    expect(bundle.settings.drawCountMax).toBe(4);
    expect(bundle.dayContexts.some((context) => context.date === '2026-12-23')).toBe(true);

    const result = await container.importService.importBundle(bundle);

    expect(result.settings).toBe(true);
    expect(result.dayContexts).toBeGreaterThan(0);
    expect((await container.dayContext.getContext('2026-12-23')).busyBlocks[0]?.label).toBe('晨会');
  });
});

describe('AI 抽取不卡住界面队列', () => {
  it('模型还没返回时，其他操作照常完成', async () => {
    const container = await newContainer();
    await container.settings.updateSettings({ drawEngine: 'ai' });
    await container.taskPool.createTask({ title: '慢 AI 任务', kind: 'flexible', weight: 'light' });

    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      await gate;
      return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
    }) as typeof fetch;

    try {
      const drawing = container.draw.draw('2026-12-24');
      const pool = await container.taskPool.listPool();

      expect(pool.map((task) => task.title)).toContain('慢 AI 任务');
      release?.();
      const result = await drawing;
      expect(result.entries.length).toBeGreaterThan(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('固定项打卡统计（R-15）', () => {
  it('routineCheckins 在途时写调用不被排到后面（TC-33）', async () => {
    let releaseRead: (() => void) | undefined;
    const readGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const events: string[] = [];
    const request: HttpRequest = async (path, init = {}) => {
      const method = init.method ?? 'GET';
      if (path.startsWith('/day-plans')) {
        events.push('read-start');
        await readGate;
        events.push('read-end');
        return [] as never;
      }
      if (path.startsWith('/tasks')) {
        if (method === 'GET') {
          events.push('write-list');
          return [] as never;
        }
        if (method === 'POST') {
          events.push('write-post');
          return JSON.parse(String(init.body)) as never;
        }
      }
      throw new Error(`unexpected ${method} ${path}`);
    };
    const container = await createContainer({ request });
    const routinePromise = container.stats.routineCheckins('2026-12-20', 7);
    const writePromise = container.taskPool.createTask({ title: '写任务', kind: 'flexible', weight: 'light' });
    const outcome = await Promise.race([
      writePromise.then(() => 'done' as const),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 100)),
    ]);
    try {
      expect(outcome).toBe('done');
      expect(events).not.toContain('read-end');
    } finally {
      releaseRead?.();
    }
    await routinePromise;
    expect(events.indexOf('write-post')).toBeLessThan(events.indexOf('read-end'));
  });

  it('写调用在途时 routineCheckins 等待写完成再读（TC-34）', async () => {
    let releaseWrite: (() => void) | undefined;
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    let postStarted: (() => void) | undefined;
    const postStartedPromise = new Promise<void>((resolve) => {
      postStarted = resolve;
    });
    const events: string[] = [];
    const request: HttpRequest = async (path, init = {}) => {
      const method = init.method ?? 'GET';
      if (path.startsWith('/tasks')) {
        if (method === 'GET') {
          events.push('write-list');
          return [] as never;
        }
        if (method === 'POST') {
          events.push('write-post-start');
          postStarted?.();
          await writeGate;
          events.push('write-post-end');
          return JSON.parse(String(init.body)) as never;
        }
      }
      if (path.startsWith('/day-plans')) {
        events.push('read-start');
        return [] as never;
      }
      throw new Error(`unexpected ${method} ${path}`);
    };
    const container = await createContainer({ request });
    const writePromise = container.taskPool.createTask({ title: '先写', kind: 'flexible', weight: 'light' });
    await postStartedPromise;
    const routinePromise = container.stats.routineCheckins('2026-12-20', 7);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events).not.toContain('read-start');
    releaseWrite?.();
    await writePromise;
    const report = await routinePromise;
    expect(report.summaries).toEqual([]);
    expect(events.indexOf('write-post-end')).toBeLessThan(events.indexOf('read-start'));
  });

  it('经既有 /api/repos 组合 day-plans 与 tasks?ids（TC-35）', async () => {
    const container = await newContainer();
    const routine = await container.routines.createRoutine({
      title: '统计固定项',
      kind: 'routine',
      cycle: 'daily',
    });
    const date = '2027-01-15';
    await server.dayPlans.save({
      date,
      entries: [
        {
          id: 'routine-entry-1',
          date,
          taskId: routine.id,
          source: 'routine',
          order: 0,
          recommendedSlot: null,
          suggestedSlot: null,
          completedAt: null,
          skippedAt: null,
          closedAt: null,
          slotIgnored: false,
          aiReason: '',
          createdAt: `${date}T01:00:00.000Z`,
        },
      ],
    });
    const paths: string[] = [];
    const recorded: HttpRequest = async (path, init) => {
      paths.push(path);
      return server.request(path, init);
    };
    const recordedContainer = await createContainer({ request: recorded });

    const report = await recordedContainer.stats.routineCheckins(date, 7);

    expect(paths).toEqual([
      '/day-plans?from=2027-01-09&to=2027-01-15',
      `/tasks?ids=${encodeURIComponent(routine.id)}`,
    ]);
    expect(report.summaries).toEqual([
      {
        taskId: routine.id,
        title: '统计固定项',
        dueDays: 1,
        completedDays: 0,
        missedDays: 1,
        completionRate: 0,
        todayStatus: 'pending',
      },
    ]);
    expect(report.details[0]).toMatchObject({
      date,
      taskId: routine.id,
      title: '统计固定项',
      status: 'pending',
      entryId: 'routine-entry-1',
      completedAt: null,
    });
  });

  it('窗口无 routine 条目时只发 day-plans 请求，不发 tasks?ids（TC-35）', async () => {
    const paths: string[] = [];
    const recorded: HttpRequest = async (path, init) => {
      paths.push(path);
      return server.request(path, init);
    };
    const container = await createContainer({ request: recorded });

    const report = await container.stats.routineCheckins('2026-11-10', 7);

    expect(paths).toEqual(['/day-plans?from=2026-11-04&to=2026-11-10']);
    expect(report.summaries).toEqual([]);
    expect(report.details).toEqual([]);
  });
});
