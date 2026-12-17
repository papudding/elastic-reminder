import { describe, expect, it } from 'vitest';
import { createHarness } from './harness.js';

describe('exportAll（NFR-06）', () => {
  it('导出任务、子任务与进度', async () => {
    const harness = createHarness();
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    const subtask = await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    await harness.taskPool.toggleSubtask(subtask.id, true);
    const standalone = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible' });
    await harness.taskPool.setProgress(standalone.id, 40);

    const bundle = await harness.exportService.exportAll();

    expect(bundle.version).toBe(1);
    expect(bundle.exportedAt).toBe('2026-12-11T01:00:00.000Z');
    expect(bundle.tasks.map((task) => task.title).sort()).toEqual(['写报告', '第一章', '读厚书'].sort());
    expect(bundle.tasks.find((task) => task.title === '写报告')?.progress).toBe(40);
    expect(bundle.tasks.find((task) => task.title === '读厚书')?.progress).toBe(100);
    expect(bundle.tasks.find((task) => task.title === '第一章')?.status).toBe('done');
  });

  it('导出今日计划与完成状态', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.draw.draw('2026-12-11');

    const bundle = await harness.exportService.exportAll();

    expect(bundle.dayPlans).toHaveLength(1);
    expect(bundle.dayPlans[0]?.entries).toHaveLength(1);
    expect(bundle.dayPlans[0]?.entries[0]?.completedAt).toBeNull();
  });

  it('已归档的任务与已完成的今日条目一并导出', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw('2026-12-11');
    await harness.taskPool.setProgress(task.id, 100);
    await harness.today.completeEntry('2026-12-11', drawn.entries[0]?.id ?? '');

    const bundle = await harness.exportService.exportAll();

    expect(bundle.tasks.find((item) => item.id === task.id)?.status).toBe('archived');
    expect(bundle.dayPlans[0]?.entries[0]?.completedAt).not.toBeNull();
  });

  it('没有数据时导出空集合', async () => {
    const harness = createHarness();

    const bundle = await harness.exportService.exportAll();

    expect(bundle.tasks).toEqual([]);
    expect(bundle.dayPlans).toEqual([]);
  });
});
describe('导出设置与日上下文', () => {
  it('导出包含设置与日上下文', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawCountMax: 4, drawEngine: 'ai' });
    await harness.dayContext.setDayType('2026-12-11', 'weekend');
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:00', end: '10:00', label: '晨会' });

    const bundle = await harness.exportService.exportAll();

    expect(bundle.settings.drawCountMax).toBe(4);
    expect(bundle.settings.drawEngine).toBe('ai');
    expect(bundle.dayContexts).toHaveLength(1);
    expect(bundle.dayContexts[0]?.dayType).toBe('weekend');
    expect(bundle.dayContexts[0]?.busyBlocks[0]?.label).toBe('晨会');
  });

  it('没有日上下文时导出空数组', async () => {
    const harness = createHarness();

    const bundle = await harness.exportService.exportAll();

    expect(bundle.dayContexts).toEqual([]);
  });
});
