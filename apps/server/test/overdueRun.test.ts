import { describe, expect, it } from 'vitest';
import { createContainer } from '../src/container.js';
import { overdueRun } from '../src/overdue/overdueRun.js';

describe('逾期结算', () => {
  it('过了约期加一次数，同一天重复跑不再加', async () => {
    const container = createContainer(':memory:');
    await container.services.taskPool.createTask({ title: '交材料', kind: 'flexible', dueDate: '2026-12-10' });
    const first = await overdueRun(container, '2026-12-13');
    expect(first.counted).toBe(1);
    const task = (await container.services.taskPool.listPool())[0];
    expect(task?.overdueCount).toBe(1);
    const second = await overdueRun(container, '2026-12-13');
    expect(second.counted).toBe(0);
    const after = (await container.services.taskPool.listPool())[0];
    expect(after?.overdueCount).toBe(1);
  });

  it('没到约期的不计数', async () => {
    const container = createContainer(':memory:');
    await container.services.taskPool.createTask({ title: '婚礼送礼', kind: 'flexible', dueDate: '2027-01-12' });
    const result = await overdueRun(container, '2026-12-13');
    expect(result.counted).toBe(0);
  });

  it('归档之后不再继续计逾期，已经记过的次数保留', async () => {
    const container = createContainer(':memory:');
    const created = await container.services.taskPool.createTask({
      title: '已经做完的任务',
      kind: 'flexible',
      dueDate: '2026-12-10',
    });
    expect((await overdueRun(container, '2026-12-13')).counted).toBe(1);
    await container.services.taskPool.archiveTask(created.id);

    expect((await overdueRun(container, '2026-12-14')).counted).toBe(0);
    const after = await container.services.taskPool.getTask(created.id);
    expect(after.overdueCount).toBe(1);
    expect(after.overdueCountedOn).toBe('2026-12-13');
  });
});
