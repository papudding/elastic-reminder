import { describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness.js';

const DATE = '2026-12-11';

async function parentWithDoneSubtasks(harness: Harness, doneCount: number) {
  const parent = await harness.taskPool.createTask({ title: 'ITKPI填写', kind: 'flexible' });
  for (let index = 0; index < doneCount; index += 1) {
    const child = await harness.taskPool.addSubtask(parent.id, {
      title: `已完成的第 ${index + 1} 步`,
      kind: 'flexible',
    });
    await harness.taskPool.toggleSubtask(child.id, true);
  }
  return parent;
}

describe('新增子任务后父进度重算', () => {
  it('4 个全勾完后再加第 5 个，父进度从 100 回落到 80', async () => {
    const harness = createHarness();
    const parent = await parentWithDoneSubtasks(harness, 4);
    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(100);

    const fifth = await harness.taskPool.addSubtask(parent.id, { title: '填写到页面', kind: 'flexible' });

    expect(fifth.progress).toBe(0);
    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(80);
  });

  it('手填 60 的任务拆第一个子任务后，进度归 0', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible' });
    await harness.taskPool.setProgress(parent.id, 60);

    await harness.taskPool.addSubtask(parent.id, { title: '写提纲', kind: 'flexible' });

    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(0);
  });

  it('直接 createTask 带 parentId 也重算父进度', async () => {
    const harness = createHarness();
    const parent = await parentWithDoneSubtasks(harness, 4);

    await harness.taskPool.createTask({ parentId: parent.id, title: '额外一步', kind: 'flexible' });

    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(80);
  });
});

describe('撤销子任务后父进度重算', () => {
  it('3 个子任务完成 2 个后撤销没动过的第 3 个，父进度从 67 回到 100', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const first = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    const second = await harness.taskPool.addSubtask(parent.id, { title: '第二章', kind: 'flexible' });
    const third = await harness.taskPool.addSubtask(parent.id, { title: '第三章', kind: 'flexible' });
    await harness.taskPool.toggleSubtask(first.id, true);
    await harness.taskPool.toggleSubtask(second.id, true);
    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(67);

    await harness.taskPool.removeSubtask(third.id);

    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(100);
  });

  it('撤销唯一的子任务后父进度归 0，不留下旧百分比', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const only = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    await harness.tasks.update({ ...(await harness.taskPool.getTask(parent.id)), progress: 70 });

    await harness.taskPool.removeSubtask(only.id);

    expect(await harness.tasks.list({ parentId: parent.id })).toHaveLength(0);
    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(0);
  });

  it('删除子任务后父进度重算', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const first = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    const second = await harness.taskPool.addSubtask(parent.id, { title: '第二章', kind: 'flexible' });
    await harness.taskPool.toggleSubtask(first.id, true);
    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(50);

    await harness.taskPool.deleteTask(second.id);

    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(100);
  });
});

describe('启动校正历史进度', () => {
  it('把写坏的父进度改回派生值，且不动 updatedAt / lastTouchedAt', async () => {
    const harness = createHarness();
    const parent = await parentWithDoneSubtasks(harness, 4);
    await harness.taskPool.addSubtask(parent.id, { title: '填写到页面', kind: 'flexible' });
    const stale = await harness.taskPool.getTask(parent.id);
    await harness.tasks.update({ ...stale, progress: 100 });
    const before = await harness.taskPool.getTask(parent.id);

    const repaired = await harness.taskPool.reconcileSubtaskProgress();

    const after = await harness.taskPool.getTask(parent.id);
    expect(repaired).toBe(1);
    expect(after.progress).toBe(80);
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(after.lastTouchedAt).toBe(before.lastTouchedAt);
    expect(await harness.taskPool.reconcileSubtaskProgress()).toBe(0);
  });
});

describe('完成父任务前的子任务门槛', () => {
  it('进度是 100 但还有子任务没勾完，完成被拒', async () => {
    const harness = createHarness();
    const parent = await parentWithDoneSubtasks(harness, 4);
    await harness.taskPool.addSubtask(parent.id, { title: '填写到页面', kind: 'flexible' });
    const stale = await harness.taskPool.getTask(parent.id);
    await harness.tasks.update({ ...stale, progress: 100 });
    const entry = await harness.draw.drawSpecific(DATE, parent.id);

    await expect(harness.today.completeEntry(DATE, entry.id)).rejects.toThrow('还有子任务没勾完');
  });

  it('子任务全部勾完后可以正常完成归档', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible' });
    const child = await harness.taskPool.addSubtask(parent.id, { title: '写提纲', kind: 'flexible' });
    await harness.taskPool.toggleSubtask(child.id, true);
    const entry = await harness.draw.drawSpecific(DATE, parent.id);

    await harness.today.completeEntry(DATE, entry.id);

    expect((await harness.taskPool.getTask(parent.id)).status).toBe('archived');
  });
});
