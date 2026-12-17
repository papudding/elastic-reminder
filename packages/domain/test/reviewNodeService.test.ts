import { describe, expect, it } from 'vitest';
import { createHarness } from './harness.js';

const DATE = '2026-12-11';

describe('runNode 09:00（FR-50）', () => {
  it('投放固定项并抽取弹性任务，发出轻通知', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.taskPool.createTask({ title: '写报告', kind: 'flexible' });

    const result = await harness.reviewNode.runNode('09:00', DATE);

    expect(result.ran).toBe(true);
    const items = await harness.today.getToday(DATE);
    expect(items).toHaveLength(3);
    expect(result.notified).toBe(true);
    expect(harness.notifier.sent[0]?.node).toBe('09:00');
  });
});

describe('runNode 14:00 / 17:00（FR-51 / FR-52）', () => {
  it('回收未完成条目（带进度）并补抽', async () => {
    const harness = createHarness([0], undefined, { clockIso: '2026-12-11T09:00:00+08:00' });
    for (const title of ['任务一', '任务二', '任务三', '任务四']) {
      await harness.taskPool.createTask({ title, kind: 'flexible' });
    }
    const drawn = await harness.draw.draw(DATE);
    const first = drawn.entries[0]?.taskId ?? '';
    await harness.taskPool.setProgress(first, 50);
    harness.clock.advance(5 * 60);

    const result = await harness.reviewNode.runNode('14:00', DATE);

    expect(result.recycled).toHaveLength(2);
    expect(result.recycled.some((task) => task.id === first && task.progress === 50)).toBe(true);
    expect(result.drawn).toHaveLength(2);
    expect(result.notified).toBe(true);
  });

  it('完成的条目不被回收', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE);
    const entry = drawn.entries[0];
    if (entry === undefined) {
      throw new Error('未抽到任务');
    }
    await harness.taskPool.setProgress(entry.taskId, 100);
    await harness.today.completeEntry(DATE, entry.id);

    const result = await harness.reviewNode.runNode('17:00', DATE);

    expect(result.recycled).toHaveLength(0);
  });

  it('当天没开过、直接跑 17:00 时固定项照样投放', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });

    await harness.reviewNode.runNode('17:00', DATE);

    const items = await harness.today.getToday(DATE);
    expect(items.some((item) => item.entry.source === 'routine')).toBe(true);
  });

  it('14:00 节点不把已投放的固定项从今日里清掉', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.reviewNode.runNode('09:00', DATE);

    await harness.reviewNode.runNode('14:00', DATE);

    const items = await harness.today.getToday(DATE);
    expect(items.filter((item) => item.entry.source === 'routine')).toHaveLength(1);
  });

  it('今天隐藏的固定项在 14:00 节点后不会复活', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.reviewNode.runNode('09:00', DATE);
    const before = await harness.today.getToday(DATE);
    const routineEntry = before.find((item) => item.task.id === routine.id);
    if (routineEntry === undefined) {
      throw new Error('固定项未投放');
    }
    await harness.today.skipEntry(DATE, routineEntry.entry.id);

    await harness.reviewNode.runNode('14:00', DATE);

    const items = await harness.today.getToday(DATE);
    expect(items.some((item) => item.task.id === routine.id)).toBe(false);
  });
});

describe('runNode 22:00（FR-53）', () => {
  it('剩余全部留库，不再补抽', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.taskPool.createTask({ title: '写报告', kind: 'flexible' });
    await harness.draw.draw(DATE);

    const result = await harness.reviewNode.runNode('22:00', DATE);

    expect(result.recycled).toHaveLength(2);
    expect(result.drawn).toHaveLength(0);
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
    expect((await harness.taskPool.listPool()).every((task) => task.status === 'pool')).toBe(true);
  });

  it('收官把没打卡的固定项也清出今日', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.reviewNode.runNode('09:00', DATE);

    await harness.reviewNode.runNode('22:00', DATE);

    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });

  it('收官后旧条目的打卡仍然有效，重新打开也不会重投', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    await harness.reviewNode.runNode('09:00', DATE);
    const entry = (await harness.today.getToday(DATE)).find((item) => item.task.id === routine.id)?.entry;
    expect(entry).toBeDefined();

    await harness.reviewNode.runNode('22:00', DATE);

    await expect(harness.today.completeEntry(DATE, entry?.id ?? '')).resolves.toBeUndefined();
    await harness.dailyFlow.openDay(DATE);
    expect((await harness.today.getToday(DATE)).some((item) => item.task.id === routine.id)).toBe(false);
  });

  it('收官后重新打开当天不会重新投放固定项', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.reviewNode.runNode('09:00', DATE);

    await harness.reviewNode.runNode('22:00', DATE);
    await harness.dailyFlow.openDay(DATE);

    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });
});

describe('今日完成（closeDay）', () => {
  it('把没打卡的固定项清出今日', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.dailyFlow.openDay(DATE);

    await harness.dailyFlow.closeDay(DATE);

    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });

  it('今日完成后旧条目的打卡仍然有效，重新打开也不会重投', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    await harness.dailyFlow.openDay(DATE);
    const entry = (await harness.today.getToday(DATE)).find((item) => item.task.id === routine.id)?.entry;
    expect(entry).toBeDefined();

    await harness.dailyFlow.closeDay(DATE);

    await expect(harness.today.completeEntry(DATE, entry?.id ?? '')).resolves.toBeUndefined();
    await harness.dailyFlow.openDay(DATE);
    expect((await harness.today.getToday(DATE)).some((item) => item.task.id === routine.id)).toBe(false);
  });
});

describe('自定义收官时间（FR-53）', () => {
  it('到点收官时间才收起固定项，22:00 不再执行', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({
      reviewNodes: ['09:00', '14:00', '17:00'],
      closingTime: '23:59',
    });
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.reviewNode.runNode('09:00', DATE);
    expect(await harness.today.getToday(DATE)).toHaveLength(1);

    const early = await harness.reviewNode.runNode('22:00', DATE);

    expect(early.ran).toBe(false);
    expect(await harness.today.getToday(DATE)).toHaveLength(1);

    const closing = await harness.reviewNode.runNode('23:59', DATE);

    expect(closing.ran).toBe(true);
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });
});

describe('日间回顾保留还没到点的任务（FR-51 / FR-52）', () => {
  it('14:00 只回收已结束的弹性任务，下午的任务留在清单里', async () => {
    const harness = createHarness();
    const afternoon = await harness.taskPool.createTask({
      title: '下午任务',
      kind: 'flexible',
      weight: 'light',
      estimatedMinutes: 30,
    });
    const morning = await harness.taskPool.createTask({
      title: '上午任务',
      kind: 'flexible',
      weight: 'light',
      estimatedMinutes: 30,
    });
    await harness.taskPool.createTask({ title: '备选任务', kind: 'flexible', weight: 'light' });
    const afternoonEntry = await harness.draw.drawSpecific(DATE, afternoon.id);
    const morningEntry = await harness.draw.drawSpecific(DATE, morning.id);
    await harness.today.setEntrySlot(DATE, afternoonEntry.id, { start: '15:00', end: '15:30' });
    await harness.today.setEntrySlot(DATE, morningEntry.id, { start: '10:00', end: '10:30' });

    const result = await harness.reviewNode.runNode('14:00', DATE);
    const items = await harness.today.getToday(DATE);

    expect(result.recycled.map((task) => task.id)).toEqual([morning.id]);
    expect(result.drawn).toHaveLength(1);
    expect(items.some((item) => item.task.id === afternoon.id)).toBe(true);
  });

  it('14:00 没回收到任务就不补抽', async () => {
    const harness = createHarness();
    const afternoon = await harness.taskPool.createTask({
      title: '下午任务',
      kind: 'flexible',
      weight: 'light',
      estimatedMinutes: 30,
    });
    const entry = await harness.draw.drawSpecific(DATE, afternoon.id);
    await harness.today.setEntrySlot(DATE, entry.id, { start: '15:00', end: '15:30' });
    await harness.taskPool.createTask({ title: '备选任务', kind: 'flexible', weight: 'light' });

    const result = await harness.reviewNode.runNode('14:00', DATE);

    expect(result.recycled).toHaveLength(0);
    expect(result.drawn).toHaveLength(0);
    expect((await harness.today.getToday(DATE)).some((item) => item.task.id === afternoon.id)).toBe(true);
  });
});

describe('节点开关与通知密度（NFR-05）', () => {
  it('设置里关掉的节点不执行', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ reviewNodes: ['09:00', '17:00'] });
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });
    await harness.draw.draw(DATE);

    const result = await harness.reviewNode.runNode('14:00', DATE);

    expect(result.ran).toBe(false);
    expect(result.recycled).toHaveLength(0);
    expect(harness.notifier.sent).toHaveLength(0);
    expect(await harness.today.getToday(DATE)).toHaveLength(1);
  });

  it('关闭通知后节点照常执行但不发通知', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ notificationsEnabled: false });
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });
    await harness.draw.draw(DATE);

    const result = await harness.reviewNode.runNode('22:00', DATE);

    expect(result.recycled).toHaveLength(1);
    expect(result.notified).toBe(false);
    expect(harness.notifier.sent).toHaveLength(0);
  });
});
