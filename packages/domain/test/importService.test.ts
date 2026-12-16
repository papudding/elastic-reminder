import { describe, expect, it } from 'vitest';
import { ConflictError, ImportService, type Task, type TaskRepository } from '../src/index.js';
import { createHarness } from './harness.js';

describe('importBundle（NFR-06 导入恢复）', () => {
  it('导入新任务与新计划', async () => {
    const harness = createHarness();
    const bundle = {
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tasks: [
        {
          id: 't-1',
          parentId: null,
          title: '导入的任务',
          note: '',
          kind: 'flexible',
          tags: ['work'],
          weight: 'heavy',
          progress: 40,
          status: 'pool',
          cycle: null,
          estimatedMinutes: 60,
          order: 0,
          lastTouchedAt: '2026-12-01T00:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          archivedAt: null,
        },
      ],
      dayPlans: [
        {
          date: '2026-12-01',
          entries: [
            {
              id: 'e-1',
              date: '2026-12-01',
              taskId: 't-1',
              source: 'draw',
              order: 0,
              recommendedSlot: null,
              slotIgnored: false,
              aiReason: '',
              completedAt: null,
              skippedAt: null,
              closedAt: null,
              createdAt: '2026-12-01T00:00:00.000Z',
            },
          ],
        },
      ],
    };

    const result = await harness.importService.importBundle(bundle);

    expect(result).toEqual({ tasks: 1, dayPlans: 1, dayContexts: 0, settings: false });
    expect((await harness.taskPool.getTask('t-1')).progress).toBe(40);
    expect((await harness.today.getToday('2026-12-01')).map((item) => item.task.title)).toEqual(['导入的任务']);
  });

  it('同 id 覆盖本地任务，本地其他任务保留', async () => {
    const harness = createHarness();
    const local = await harness.taskPool.createTask({ title: '本地任务', kind: 'flexible' });
    const overwritten = await harness.taskPool.createTask({ title: '旧标题', kind: 'flexible' });

    await harness.importService.importBundle({
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tasks: [{ ...overwritten, title: '导入的新标题', progress: 70 }],
      dayPlans: [],
    });

    expect((await harness.taskPool.getTask(overwritten.id)).title).toBe('导入的新标题');
    expect((await harness.taskPool.getTask(overwritten.id)).progress).toBe(70);
    expect((await harness.taskPool.getTask(local.id)).title).toBe('本地任务');
  });

  it('计划按条目 id 合并，本地条目保留', async () => {
    const harness = createHarness();
    const localTask = await harness.taskPool.createTask({ title: '本地任务', kind: 'flexible' });
    await harness.draw.drawSpecific('2026-12-02', localTask.id);
    const localPlan = await harness.dayPlans.get('2026-12-02');

    await harness.importService.importBundle({
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tasks: [],
      dayPlans: [
        {
          date: '2026-12-02',
          entries: [
            {
              id: 'e-import',
              date: '2026-12-02',
              taskId: localTask.id,
              source: 'manual',
              order: 1,
              recommendedSlot: null,
              slotIgnored: false,
              aiReason: '',
              completedAt: null,
              skippedAt: null,
              closedAt: null,
              createdAt: '2026-12-02T00:00:00.000Z',
            },
          ],
        },
      ],
    });

    const merged = await harness.dayPlans.get('2026-12-02');
    expect(merged.entries.map((entry) => entry.id).sort()).toEqual(
      [...localPlan.entries.map((entry) => entry.id), 'e-import'].sort(),
    );
  });

  it('不支持的版本抛冲突', async () => {
    const harness = createHarness();

    await expect(
      harness.importService.importBundle({ version: 2, exportedAt: '', tasks: [], dayPlans: [] }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('结构不合法时抛校验错误且不写入', async () => {
    const harness = createHarness();

    await expect(
      harness.importService.importBundle({ version: 1, exportedAt: '', tasks: [{ id: 'x' }], dayPlans: [] }),
    ).rejects.toThrow();
    expect(await harness.taskPool.listPool()).toHaveLength(0);
  });

  it('导出再导入后数据一致', async () => {
    const source = createHarness();
    const task = await source.taskPool.createTask({ title: '往返任务', kind: 'flexible', weight: 'light' });
    await source.draw.drawSpecific('2026-12-03', task.id);
    const bundle = await source.exportService.exportAll();

    const target = createHarness();
    await target.importService.importBundle(bundle);

    expect((await target.taskPool.listPool()).map((item) => item.title)).toEqual(['往返任务']);
    expect(await target.today.getToday('2026-12-03')).toHaveLength(1);
  });
});

describe('导入设置与日上下文', () => {
  it('导入覆盖设置并写入日上下文', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawCountMin: 2 });

    const result = await harness.importService.importBundle({
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tasks: [],
      dayPlans: [],
      settings: { drawCountMin: 2, drawCountMax: 4, drawEngine: 'ai' },
      dayContexts: [
        { date: '2026-12-01', dayType: 'weekend', busyBlocks: [], cycleOverride: 'weekend' },
      ],
    });

    expect(result).toEqual({ tasks: 0, dayPlans: 0, dayContexts: 1, settings: true });
    expect((await harness.settings.get()).drawCountMax).toBe(4);
    expect((await harness.settings.get()).drawEngine).toBe('ai');
    expect((await harness.dayContexts.get('2026-12-01'))?.dayType).toBe('weekend');
  });

  it('旧版文件没有这两个字段时照常导入且不动本地设置', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawCountMin: 3 });

    const result = await harness.importService.importBundle({
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tasks: [],
      dayPlans: [],
    });

    expect(result).toEqual({ tasks: 0, dayPlans: 0, dayContexts: 0, settings: false });
    expect((await harness.settings.get()).drawCountMin).toBe(3);
  });

  it('旧设置的 23:59 节点导入后变成收官时间', async () => {
    const harness = createHarness();

    await harness.importService.importBundle({
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tasks: [],
      dayPlans: [],
      settings: { reviewNodes: ['09:00', '14:00', '17:00', '23:59'] },
    });

    const settings = await harness.settings.get();
    expect(settings.closingTime).toBe('23:59');
    expect(settings.reviewNodes).toEqual(['09:00', '14:00', '17:00']);
  });

  it('日上下文结构不合法时拒绝且不写入', async () => {
    const harness = createHarness();

    await expect(
      harness.importService.importBundle({
        version: 1,
        exportedAt: '',
        tasks: [],
        dayPlans: [],
        dayContexts: [{ date: '2026-13-01', dayType: 'weekend', busyBlocks: [], cycleOverride: null }],
      }),
    ).rejects.toThrow();
    expect(await harness.dayContexts.get('2026-13-01')).toBeNull();
  });

  it('导出再导入后设置与日上下文一致', async () => {
    const source = createHarness();
    await source.settingsService.updateSettings({ drawCountMax: 5, notificationsEnabled: false });
    await source.dayContext.setDayType('2026-12-03', 'weekend');
    const bundle = await source.exportService.exportAll();

    const target = createHarness();
    await target.importService.importBundle(bundle);

    expect((await target.settings.get()).drawCountMax).toBe(5);
    expect((await target.settings.get()).notificationsEnabled).toBe(false);
    expect((await target.dayContexts.get('2026-12-03'))?.dayType).toBe('weekend');
  });
});

describe('导入的设置不合法', () => {
  it('抽取下限大于上限时拒绝且不写入', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawCountMax: 3 });

    await expect(
      harness.importService.importBundle({
        version: 1,
        exportedAt: '',
        tasks: [],
        dayPlans: [],
        settings: { drawCountMin: 5, drawCountMax: 2 },
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect((await harness.settings.get()).drawCountMax).toBe(3);
  });


  it('子任务排在父任务前面也能导进去（SQLite 外键要求父先落库）', async () => {
    const harness = createHarness();
    const inserted: string[] = [];
    const tasks: TaskRepository = {
      get: (id) => harness.tasks.get(id),
      listByIds: (ids) => harness.tasks.listByIds(ids),
      list: (filter) => harness.tasks.list(filter),
      update: (task) => harness.tasks.update(task),
      remove: (id) => harness.tasks.remove(id),
      insert: async (task) => {
        if (task.parentId !== null && !inserted.includes(task.parentId)) {
          throw new Error('FOREIGN KEY constraint failed');
        }
        inserted.push(task.id);
        await harness.tasks.insert(task);
      },
    };
    const service = new ImportService({
      tasks,
      dayPlans: harness.dayPlans,
      settings: harness.settings,
      dayContexts: harness.dayContexts,
    });
    const base = {
      note: '',
      kind: 'flexible' as const,
      tags: [],
      weight: 'light' as const,
      progress: 0,
      status: 'pool' as const,
      cycle: null,
      cycleWeekday: null,
      estimatedMinutes: null,
      fixedTime: null,
      order: 0,
      lastTouchedAt: '2026-12-01T00:00:00.000Z',
      lastRejectedAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      archivedAt: null,
    };
    const child: Task = { ...base, id: 'child', parentId: 'parent', title: '子任务' };
    const parent: Task = { ...base, id: 'parent', parentId: null, title: '父任务' };

    await service.importBundle({ version: 1, tasks: [child, parent], dayPlans: [] });

    expect(inserted).toEqual(['parent', 'child']);
    expect((await harness.tasks.get('child'))?.parentId).toBe('parent');
  });
});
