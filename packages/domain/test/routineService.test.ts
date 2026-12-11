import { describe, expect, it } from 'vitest';
import { ConflictError } from '../src/index.js';
import { createHarness } from './harness.js';

describe('createRoutine', () => {
  it('必须指定周期', async () => {
    const harness = createHarness();

    await expect(
      harness.routines.createRoutine({ title: '背单词', kind: 'routine' }),
    ).rejects.toThrow(ConflictError);
  });

  it('创建后进入固定项分区', async () => {
    const harness = createHarness();

    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'weekday',
    });

    expect(routine.kind).toBe('routine');
    expect(await harness.routines.listRoutines()).toHaveLength(1);
  });
});

describe('materializeForDate', () => {
  it('按周期投放', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'weekday' });

    const friday = await harness.routines.materializeForDate('2026-12-11');
    const saturday = await harness.routines.materializeForDate('2026-12-12');

    expect(friday.entries).toHaveLength(1);
    expect(friday.entries[0]?.source).toBe('routine');
    expect(saturday.entries).toHaveLength(0);
  });

  it('同一天重复投放不会产生重复条目', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });

    await harness.routines.materializeForDate('2026-12-11');
    const second = await harness.routines.materializeForDate('2026-12-11');

    expect(second.entries).toHaveLength(1);
  });

  it('已归档的固定项不再投放', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    await harness.taskPool.archiveTask(routine.id);

    const plan = await harness.routines.materializeForDate('2026-12-11');

    expect(plan.entries).toHaveLength(0);
  });
});

describe('demoteToFlexible（FR-34）', () => {
  it('降级后进入弹性库，不再出现在固定项分区', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });

    const demoted = await harness.routines.demoteToFlexible(routine.id);

    expect(demoted.kind).toBe('flexible');
    expect(demoted.cycle).toBeNull();
    expect(demoted.status).toBe('pool');
    expect(await harness.routines.listRoutines()).toHaveLength(0);
    expect((await harness.taskPool.listPool()).some((task) => task.id === routine.id)).toBe(true);
  });

  it('弹性任务不能降级', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    await expect(harness.routines.demoteToFlexible(task.id)).rejects.toThrow(ConflictError);
  });
});

describe('demoteToFlexible 与今日条目', () => {
  it('降级时清掉已投放的固定项条目', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate('2026-12-11');

    await harness.routines.demoteToFlexible(routine.id);

    expect(await harness.today.getToday('2026-12-11')).toHaveLength(0);
  });
});
