import { describe, expect, it } from 'vitest';
import { taskSchema } from '../src/index.js';
import { createHarness } from './harness.js';

const DATE = '2026-12-11';

describe('openDay', () => {
  it('投放固定项并抽取弹性任务', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });

    const items = await harness.dailyFlow.openDay(DATE);

    expect(items.map((item) => item.entry.source)).toEqual(['routine', 'draw']);
  });

  it('新的一天打开时，先把前一天没回收的任务放回总库', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '没做完的报告', kind: 'flexible', weight: 'light' });
    await harness.dailyFlow.openDay('2026-12-10');

    await harness.dailyFlow.openDay(DATE);

    const pool = await harness.taskPool.listPool();
    expect(pool.map((item) => item.id)).toContain(task.id);
    expect(await harness.today.getToday('2026-12-10')).toHaveLength(0);
  });

  it('状态写着「今天」但不在清单里的任务，打开时自动放回库', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '幽灵任务', kind: 'flexible', weight: 'light' });
    await harness.dailyFlow.openDay(DATE);
    const plan = await harness.dayPlans.get(DATE);
    // 模拟计划被清空/条目被别处删掉，任务状态却还停在 today
    await harness.dayPlans.save({ date: DATE, entries: [] });
    expect((await harness.taskPool.getTask(task.id)).status).toBe('today');

    const repaired = await harness.today.syncTodayStatus(DATE);

    expect(repaired.returned).toBe(1);
    expect((await harness.taskPool.getTask(task.id)).status).toBe('pool');
    expect(plan.entries).toHaveLength(1);
  });

  it('清单里已经有条目、状态还在库时，打开今日会归位', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '填 ITKPI', kind: 'flexible' });
    await harness.draw.drawSpecific(DATE, task.id);
    // 模拟旧版本只写条目、不改状态留下的数据；之后约期改到别天，没有别的路径会再修它。
    await harness.tasks.update(taskSchema.parse({ ...task, status: 'pool' }));

    await harness.dailyFlow.openDay(DATE);

    expect((await harness.taskPool.getTask(task.id)).status).toBe('today');
  });

  it('重复打开当天不会重复抽取', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });

    await harness.dailyFlow.openDay(DATE);
    const again = await harness.dailyFlow.openDay(DATE);

    expect(again.filter((item) => item.entry.source === 'draw')).toHaveLength(1);
  });
});

describe('closeDay', () => {
  it('未做完的任务带进度回库', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    await harness.dailyFlow.openDay(DATE);
    await harness.taskPool.setProgress(task.id, 40);

    const recycled = await harness.dailyFlow.closeDay(DATE);

    expect(recycled).toHaveLength(1);
    expect(recycled[0]?.status).toBe('pool');
    expect(recycled[0]?.progress).toBe(40);
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });
});
