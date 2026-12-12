import { describe, expect, it } from 'vitest';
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
});
