import { describe, expect, it } from 'vitest';
import { ConflictError } from '../src/index.js';
import { createHarness, type Harness } from './harness.js';

async function seedFlexible(harness: Harness, specs: { title: string; weight: 'light' | 'medium' | 'heavy' }[]) {
  for (const spec of specs) {
    await harness.taskPool.createTask({ title: spec.title, kind: 'flexible', weight: spec.weight });
  }
}

describe('draw', () => {
  it('按设置下限抽取，且至少含一条轻量任务', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [
      { title: '写报告', weight: 'heavy' },
      { title: '整理房间', weight: 'heavy' },
      { title: '拉伸两分钟', weight: 'light' },
    ]);

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(2);
    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.some((task) => task?.weight === 'light')).toBe(true);
  });

  it('抽中的任务进入今日状态', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [{ title: '看书', weight: 'light' }]);

    const result = await harness.draw.draw('2026-12-11');

    const task = await harness.tasks.get(result.entries[0]?.taskId ?? '');
    expect(task?.status).toBe('today');
  });

  it('已在今日列表的任务不会重复抽', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [{ title: '看书', weight: 'light' }]);

    await harness.draw.draw('2026-12-11');
    const second = await harness.draw.draw('2026-12-11');

    expect(second.entries).toHaveLength(0);
  });

  it('当天窗口被忙碌时段占满时不抽任务', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [{ title: '看书', weight: 'light' }]);
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:00', end: '22:00', label: '全天会议' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toEqual([]);
    expect(result.reasons['2026-12-11']).toContain('没有空闲时段');
  });

  it('按子任务粒度抽取', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawGranularity: 'subtask' });
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    await harness.taskPool.addSubtask(parent.id, { title: '第二章', kind: 'flexible' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(2);
    const picked = await harness.tasks.get(result.entries[0]?.taskId ?? '');
    expect(picked?.parentId).toBe(parent.id);
  });
});

describe('drawSpecific', () => {
  it('把在库任务放进今日列表', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    const entry = await harness.draw.drawSpecific('2026-12-11', task.id);

    expect(entry.source).toBe('manual');
    expect((await harness.tasks.get(task.id))?.status).toBe('today');
  });

  it('固定项不能手动放进今日列表', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });

    await expect(harness.draw.drawSpecific('2026-12-11', routine.id)).rejects.toThrow(ConflictError);
  });

  it('已在今日列表的任务不能重复放入', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });
    await harness.draw.drawSpecific('2026-12-11', task.id);

    await expect(harness.draw.drawSpecific('2026-12-11', task.id)).rejects.toThrow(ConflictError);
  });
});
