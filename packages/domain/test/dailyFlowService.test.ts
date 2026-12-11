import { describe, expect, it } from 'vitest';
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
