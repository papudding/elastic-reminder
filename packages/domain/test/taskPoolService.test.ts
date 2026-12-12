import { describe, expect, it } from 'vitest';
import { ConflictError } from '../src/index.js';
import { createHarness } from './harness.js';

describe('createTask', () => {
  it('新增的任务落在库里，进度为 0', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    expect(task.status).toBe('pool');
    expect(task.progress).toBe(0);
    expect(task.order).toBe(0);
    expect(await harness.taskPool.getTask(task.id)).toEqual(task);
  });

  it('子任务继承主任务类型并按顺序编号', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const first = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    const second = await harness.taskPool.addSubtask(parent.id, { title: '第二章', kind: 'flexible' });

    expect(first.parentId).toBe(parent.id);
    expect(first.order).toBe(0);
    expect(second.order).toBe(1);
  });

  it('撤销拆分：没动过的子任务可以从父任务下摘掉', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const kept = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    const removed = await harness.taskPool.addSubtask(parent.id, { title: '第二章', kind: 'flexible' });

    await harness.taskPool.removeSubtask(removed.id);

    const siblings = await harness.tasks.list({ parentId: parent.id });
    expect(siblings.map((task) => task.id)).toEqual([kept.id]);
    expect(await harness.tasks.get(removed.id)).toBeNull();
  });

  it('撤销拆分：进度已动的子任务不给删，提示走归档', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const subtask = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    await harness.taskPool.toggleSubtask(subtask.id, true);

    await expect(harness.taskPool.removeSubtask(subtask.id)).rejects.toThrow(/归档/);
    expect(await harness.tasks.get(subtask.id)).not.toBeNull();
  });

  it('撤销拆分：主任务不能走这个入口', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });

    await expect(harness.taskPool.removeSubtask(parent.id)).rejects.toThrow(ConflictError);
  });

  it('子任务不能再拆子任务', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const subtask = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });

    await expect(
      harness.taskPool.addSubtask(subtask.id, { title: '第一节', kind: 'flexible' }),
    ).rejects.toThrow(ConflictError);
  });

  it('预估耗时不是正整数时给出中文提示', async () => {
    const harness = createHarness();

    await expect(
      harness.taskPool.createTask({ title: '看书', kind: 'flexible', estimatedMinutes: 0 }),
    ).rejects.toThrow('预估分钟需为正整数');
  });
});

describe('updateTask', () => {
  it('改动写入并刷新最后触动时间', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });
    harness.clock.advance(60);

    const updated = await harness.taskPool.updateTask(task.id, { title: '看《人类简史》', weight: 'light' });

    expect(updated.title).toBe('看《人类简史》');
    expect(updated.weight).toBe('light');
    expect(updated.lastTouchedAt).not.toBe(task.lastTouchedAt);
  });
});

describe('toggleSubtask', () => {
  it('勾选子任务回写主任务进度', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const first = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    await harness.taskPool.addSubtask(parent.id, { title: '第二章', kind: 'flexible' });

    await harness.taskPool.toggleSubtask(first.id, true);

    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(50);
  });

  it('取消勾选后进度回退', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const first = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    await harness.taskPool.toggleSubtask(first.id, true);

    const subtask = await harness.taskPool.toggleSubtask(first.id, false);

    expect(subtask.status).toBe('pool');
    expect((await harness.taskPool.getTask(parent.id)).progress).toBe(0);
  });

  it('主任务不能当子任务勾选', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });

    await expect(harness.taskPool.toggleSubtask(parent.id, true)).rejects.toThrow(ConflictError);
  });
});

describe('setProgress', () => {
  it('记录进度且限制在 0～100', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible' });

    expect((await harness.taskPool.setProgress(task.id, 60)).progress).toBe(60);
    expect((await harness.taskPool.setProgress(task.id, 150)).progress).toBe(100);
  });

  it('有子任务的任务拒绝手填进度', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });

    await expect(harness.taskPool.setProgress(parent.id, 30)).rejects.toThrow(ConflictError);
  });
});

describe('deleteTask', () => {
  it('删除主任务连带删除子任务', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const subtask = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });

    await harness.taskPool.deleteTask(parent.id);

    expect(await harness.tasks.get(parent.id)).toBeNull();
    expect(await harness.tasks.get(subtask.id)).toBeNull();
  });
});

describe('archiveTask', () => {
  it('在库任务可以归档', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    const archived = await harness.taskPool.archiveTask(task.id);

    expect(archived.status).toBe('archived');
    expect(archived.archivedAt).not.toBeNull();
  });

  it('今日任务不能直接归档', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });
    await harness.tasks.update({ ...task, status: 'today' });

    await expect(harness.taskPool.archiveTask(task.id)).rejects.toThrow();
  });
});

describe('restoreTask（归档放回库里）', () => {
  it('归档任务放回库并清掉归档时间', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.taskPool.setProgress(task.id, 100);
    await harness.taskPool.archiveTask(task.id);

    const restored = await harness.taskPool.restoreTask(task.id);

    expect(restored.status).toBe('pool');
    expect(restored.archivedAt).toBeNull();
    expect(restored.progress).toBe(0);
  });

  it('没归档的任务不能恢复', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    await expect(harness.taskPool.restoreTask(task.id)).rejects.toThrow();
  });

  it('恢复后可以重新被抽进今日', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.taskPool.archiveTask(task.id);
    await harness.taskPool.restoreTask(task.id);

    const entry = await harness.draw.drawSpecific('2026-12-11', task.id);

    expect(entry.taskId).toBe(task.id);
  });
});

describe('url 字段', () => {
  it('存得了 http 链接，读写都带着', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({
      title: '打卡页',
      kind: 'flexible',
      url: 'https://example.com/checkin',
    });

    expect(task.url).toBe('https://example.com/checkin');
    expect((await harness.tasks.get(task.id))?.url).toBe('https://example.com/checkin');
  });

  it('拒绝非 http 协议的链接', async () => {
    const harness = createHarness();
    await expect(
      harness.taskPool.createTask({ title: '坏链接', kind: 'flexible', url: 'javascript:alert(1)' }),
    ).rejects.toThrow();
  });
});
