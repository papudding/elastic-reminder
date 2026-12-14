import { beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type ServerContainer } from '../src/container.js';
import { dueDigestRun } from '../src/due/dueDigestRun.js';
import { createDueDigestScheduler } from '../src/due/dueDigestScheduler.js';

let container: ServerContainer;

const sent: Array<{ title: string; body: string }> = [];
const sender = {
  configured: true,
  lastError: null as string | null,
  send: async (message: { title: string; body: string }) => {
    sent.push(message);
    return true;
  },
};

function clockAt(iso: string) {
  const at = new Date(iso);
  return { now: () => at };
}

beforeEach(() => {
  container = createContainer(':memory:');
  sent.length = 0;
  // 建表：和 schema 里的 due_digests 一致（createContainer 走同一份 schema）。
});

describe('截止日次日晨报', () => {
  it('08:00 推一条，同一天只推一次，重启也不重复', async () => {
    const task = await container.services.taskPool.createTask({
      title: '交周报',
      kind: 'flexible',
      weight: 'medium',
      dueDate: '2026-12-14',
    });
    expect(task.id).toBeTruthy();

    const first = createDueDigestScheduler({
      tasks: container.services.taskPool,
      db: container.db,
      sender,
      clock: clockAt('2026-12-15T07:59:00'),
      logger: () => undefined,
    });
    expect(await first.tick()).toBe(0);

    const at8 = createDueDigestScheduler({
      tasks: container.services.taskPool,
      db: container.db,
      sender,
      clock: clockAt('2026-12-15T08:00:00'),
      logger: () => undefined,
    });
    expect(await at8.tick()).toBe(1);
    expect(sent[0]?.title).toContain('昨天有 1 条到截止日没做完');
    expect(await at8.tick()).toBe(0);

    // 模拟重启：新实例再跑，DB 里已有记录，不重复推
    const restarted = createDueDigestScheduler({
      tasks: container.services.taskPool,
      db: container.db,
      sender,
      clock: clockAt('2026-12-15T08:00:30'),
      logger: () => undefined,
    });
    expect(await restarted.tick()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('做完的任务不算没完成，没到 08:00 不推', async () => {
    const done = await container.services.taskPool.createTask({
      title: '已交的周报',
      kind: 'flexible',
      weight: 'light',
      dueDate: '2026-12-14',
    });
    await container.services.taskPool.setProgress(done.id, 100);

    const early = createDueDigestScheduler({
      tasks: container.services.taskPool,
      db: container.db,
      sender,
      clock: clockAt('2026-12-15T07:30:00'),
      logger: () => undefined,
    });
    expect(await early.tick()).toBe(0);
    expect(await dueDigestRun({ tasks: container.services.taskPool, db: container.db, sender, clock: clockAt('2026-12-15T08:00:00') }, '2026-12-15')).toEqual({
      yesterday: '2026-12-14',
      unfinished: 0,
      sent: 0,
    });
    expect(sent).toHaveLength(0);
  });
});
