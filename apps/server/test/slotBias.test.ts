import { describe, expect, it } from 'vitest';
import { createContainer } from '../src/container.js';

const DATE = '2026-12-11';

describe('FR-73 排布原值落库', () => {
  it('suggestedSlot 与 recommendedSlot 一起过一遍 SQLite 还能读回来', async () => {
    const container = createContainer(':memory:');
    const { taskPool, draw, schedule } = container.services;

    const task = await taskPool.createTask({ title: '回消息', kind: 'flexible', weight: 'light' });
    await draw.drawSpecific(DATE, task.id);
    await schedule.recommendSlots(DATE);

    const plan = await container.repositories.dayPlans.get(DATE);
    const entry = plan.entries.find((item) => item.taskId === task.id);
    expect(entry?.suggestedSlot).toEqual({ start: '09:00', end: '09:15' });
    expect(entry?.suggestedSlot).toEqual(entry?.recommendedSlot);
  });
});
