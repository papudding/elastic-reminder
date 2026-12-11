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

describe('draw 标签比例（FR-16）', () => {
  async function seedTagged(harness: Harness, workFirst: boolean) {
    const work = ['写周报', '改方案', '回邮件'];
    const personal = ['看书', '散步', '整理相册'];
    for (const title of workFirst ? [...work, ...personal] : [...personal, ...work]) {
      const tags = work.includes(title) ? ['work'] : ['personal'];
      await harness.taskPool.createTask({ title, kind: 'flexible', tags });
    }
  }

  it('上班日抽 3 条时七成工作三成个人', async () => {
    const harness = createHarness();
    await seedTagged(harness, false);

    const result = await harness.draw.draw('2026-12-11', { count: 3 });

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.filter((task) => task?.tags.includes('work'))).toHaveLength(2);
    expect(picked.filter((task) => task?.tags.includes('personal'))).toHaveLength(1);
  });

  it('切成周末后比例反转', async () => {
    const harness = createHarness();
    await seedTagged(harness, true);
    await harness.dayContext.setDayType('2026-12-11', 'weekend');

    const result = await harness.draw.draw('2026-12-11', { count: 3 });

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.filter((task) => task?.tags.includes('work'))).toHaveLength(1);
    expect(picked.filter((task) => task?.tags.includes('personal'))).toHaveLength(2);
  });

  it('设置里改比例后按新比例抽', async () => {
    const harness = createHarness();
    await seedTagged(harness, true);
    await harness.settingsService.updateSettings({ workdayTagRatio: { work: 0, personal: 1 } });

    const result = await harness.draw.draw('2026-12-11', { count: 3 });

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.every((task) => task?.tags.includes('personal'))).toBe(true);
  });
});

describe('draw 空闲缝隙（FR-42）', () => {
  it('预估耗时放不进缝隙的任务不进入抽取', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({
      title: '写长文',
      kind: 'flexible',
      weight: 'heavy',
      estimatedMinutes: 60,
    });
    await harness.taskPool.createTask({
      title: '回消息',
      kind: 'flexible',
      weight: 'light',
      estimatedMinutes: 20,
    });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:30', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(1);
    expect((await harness.tasks.get(result.entries[0]?.taskId ?? ''))?.title).toBe('回消息');
  });

  it('没填预估耗时的任务不受缝隙长度限制', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '写长文', kind: 'flexible', weight: 'heavy' });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:30', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(1);
  });

  it('缝隙碎片化时优先轻量与中等任务', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '中等活', kind: 'flexible', weight: 'medium' });
    await harness.taskPool.createTask({ title: '小活', kind: 'flexible', weight: 'light' });
    await harness.taskPool.createTask({ title: '硬骨头', kind: 'flexible', weight: 'heavy' });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:45', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.map((task) => task?.weight).sort()).toEqual(['light', 'medium']);
  });

  it('所有任务都放不进缝隙时说明原因', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({
      title: '写长文',
      kind: 'flexible',
      estimatedMinutes: 120,
    });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:45', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toEqual([]);
    expect(result.reasons['2026-12-11']).toContain('放不下');
  });

  it('手动放进今日不受缝隙限制', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({
      title: '写长文',
      kind: 'flexible',
      estimatedMinutes: 120,
    });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:45', end: '22:00', label: '外出' });

    const entry = await harness.draw.drawSpecific('2026-12-11', task.id);

    expect(entry.taskId).toBe(task.id);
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
