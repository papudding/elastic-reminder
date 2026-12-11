import { describe, expect, it } from 'vitest';
import { ConflictError } from '../src/index.js';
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
              createdAt: '2026-12-01T00:00:00.000Z',
            },
          ],
        },
      ],
    };

    const result = await harness.importService.importBundle(bundle);

    expect(result).toEqual({ tasks: 1, dayPlans: 1 });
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
