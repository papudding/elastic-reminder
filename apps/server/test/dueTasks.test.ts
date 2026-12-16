import { describe, expect, it } from 'vitest';
import { taskSchema } from '@elastic-reminder/domain';
import { createContainer } from '../src/container.js';

function setup() {
  const container = createContainer(':memory:');
  return container;
}

describe('约期任务', () => {
  it('约期当天强制进清单，带时间的钉在那一刻', async () => {
    const container = setup();
    const { services } = container;
    const task = await services.taskPool.createTask({
      title: '婚礼送礼',
      kind: 'flexible',
      dueDate: '2026-12-13',
      dueTime: '15:00',
    });
    const items = await services.dailyFlow.openDay('2026-12-13');
    const entry = items.find((item) => item.task.id === task.id);
    expect(entry?.entry.source).toBe('manual');
    expect(entry?.entry.recommendedSlot).toEqual({ start: '15:00', end: '15:30' });
  });

  it('约期在未来的任务不参与今天的抽取', async () => {
    const container = setup();
    const { services } = container;
    await services.taskPool.createTask({ title: '一个月后的会', kind: 'flexible', dueDate: '2027-01-12' });
    const items = await services.dailyFlow.openDay('2026-12-13');
    expect(items.some((item) => item.task.title === '一个月后的会')).toBe(false);
  });

  it('同一天打开两次不会重复加', async () => {
    const container = setup();
    const { services } = container;
    await services.taskPool.createTask({ title: '时光机', kind: 'flexible', dueDate: '2026-12-13' });
    await services.dailyFlow.openDay('2026-12-13');
    const items = await services.dailyFlow.openDay('2026-12-13');
    expect(items.filter((item) => item.task.title === '时光机')).toHaveLength(1);
  });

  it('约期任务进清单时状态改成今日', async () => {
    const container = setup();
    const { services } = container;
    const task = await services.taskPool.createTask({
      title: '今天截止',
      kind: 'flexible',
      dueDate: '2026-12-13',
    });

    await services.dailyFlow.openDay('2026-12-13');

    expect((await services.taskPool.getTask(task.id)).status).toBe('today');
  });

  it('约期任务可以直接完成', async () => {
    const container = setup();
    const { services } = container;
    const task = await services.taskPool.createTask({
      title: '今天截止',
      kind: 'flexible',
      dueDate: '2026-12-13',
    });
    const items = await services.dailyFlow.openDay('2026-12-13');
    const item = items.find((candidate) => candidate.task.id === task.id);
    if (item === undefined) {
      throw new Error('约期任务没进清单');
    }
    await services.taskPool.setProgress(task.id, 100);

    await expect(services.today.completeEntry('2026-12-13', item.entry.id)).resolves.toBeUndefined();
    expect((await services.taskPool.getTask(task.id)).status).toBe('archived');
  });

  it('旧数据里约期任务状态还在库里时，完成会自动归位', async () => {
    const container = setup();
    const { services, repositories } = container;
    const task = await services.taskPool.createTask({
      title: '今天截止',
      kind: 'flexible',
      dueDate: '2026-12-13',
    });
    const items = await services.dailyFlow.openDay('2026-12-13');
    const item = items.find((candidate) => candidate.task.id === task.id);
    if (item === undefined) {
      throw new Error('约期任务没进清单');
    }
    // 模拟修复前写下的数据：条目在今日，任务状态还是 pool。
    await repositories.tasks.update(taskSchema.parse({ ...task, status: 'pool' }));
    await services.taskPool.setProgress(task.id, 100);

    await expect(services.today.completeEntry('2026-12-13', item.entry.id)).resolves.toBeUndefined();
    expect((await services.taskPool.getTask(task.id)).status).toBe('archived');
  });
});
