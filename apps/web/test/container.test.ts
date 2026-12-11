import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '../src/data/container';
import { openLocalDatabase } from '../src/data/indexedDb/database';

describe('本地容器（IndexedDB）', () => {
  it('加任务 → 抽取 → 改进度 → 完成归档', async () => {
    const container = await createContainer();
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
    const container = await createContainer();
    const task = await container.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    await container.dailyFlow.openDay('2026-12-12');
    await container.taskPool.setProgress(task.id, 40);

    const recycled = await container.dailyFlow.closeDay('2026-12-12');

    expect(recycled.map((item) => item.id)).toContain(task.id);
    expect((await container.taskPool.getTask(task.id)).progress).toBe(40);
    expect((await container.taskPool.getTask(task.id)).status).toBe('pool');
  });

  it('固定项按周期投放，删除后连带清掉今日条目', async () => {
    const container = await createContainer();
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
    const container = await createContainer();
    const parent = await container.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const subtask = await container.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });

    await container.taskPool.deleteTask(parent.id);

    const remaining = await container.taskPool.listPool();
    expect(remaining.some((task) => task.id === parent.id)).toBe(false);
    expect(remaining.some((task) => task.id === subtask.id)).toBe(false);
  });

  it('任务库按标签筛选', async () => {
    const container = await createContainer();
    await container.taskPool.createTask({ title: '写周报', kind: 'flexible', tags: ['work'] });

    const work = await container.taskPool.listPool({ tag: 'work' });

    expect(work.some((task) => task.title === '写周报')).toBe(true);
  });

  it('设置写入后可读回', async () => {
    const container = await createContainer();

    await container.settings.updateSettings({ drawGranularity: 'subtask', drawCountMin: 3 });

    const settings = await container.settings.getSettings();
    expect(settings.drawGranularity).toBe('subtask');
    expect(settings.drawCountMin).toBe(3);
  });

  it('22:00 回顾节点把未完成任务留库（无通知环境不报错）', async () => {
    const container = await createContainer();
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
    const container = await createContainer();
    const task = await container.taskPool.createTask({ title: '老任务', kind: 'flexible' });
    const db = await openLocalDatabase();
    const stored = await db.get('tasks', task.id);
    if (stored === undefined) {
      throw new Error('任务未写入');
    }
    await db.put('tasks', { ...stored, lastTouchedAt: '2020-01-01T00:00:00.000Z' });

    const candidates = await container.stale.listRemindCandidates();

    expect(candidates.map((item) => item.id)).toContain(task.id);
  });
});
