import { describe, expect, it, vi } from 'vitest';
import { createContainer } from '../src/container.js';
import { dueNoticeRun } from '../src/due/dueNoticeRun.js';

describe('约期提前提醒', () => {
  it('提前 2 天推一次，重复跑不再推', async () => {
    const container = createContainer(':memory:');
    await container.services.taskPool.createTask({ title: '交材料', kind: 'flexible', dueDate: '2026-12-15' });
    const send = vi.fn(async () => true);
    const deps = { tasks: container.services.taskPool, db: container.db, sender: { send } as never, clock: { now: () => new Date('2026-12-13T20:00:00') } };
    const first = await dueNoticeRun(deps, '2026-12-13');
    const second = await dueNoticeRun(deps, '2026-12-13');
    expect(first.sent).toBe(1);
    expect(second.sent).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('不是 2 天后到期的不推', async () => {
    const container = createContainer(':memory:');
    await container.services.taskPool.createTask({ title: '远期的', kind: 'flexible', dueDate: '2026-12-20' });
    const send = vi.fn(async () => true);
    const deps = { tasks: container.services.taskPool, db: container.db, sender: { send } as never, clock: { now: () => new Date('2026-12-13T20:00:00') } };
    expect((await dueNoticeRun(deps, '2026-12-13')).sent).toBe(0);
  });
});
