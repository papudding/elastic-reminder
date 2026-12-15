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

describe('weekly 周期（FR-75）', () => {
  it('每周三只在那一天投放', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '下班跑步', kind: 'routine', cycle: 'weekly', cycleWeekday: 3 });

    const thursday = await harness.routines.materializeForDate('2026-12-17');
    const wednesday = await harness.routines.materializeForDate('2026-12-16');

    expect(thursday.entries).toHaveLength(0);
    expect(wednesday.entries).toHaveLength(1);
  });

  it('每周固定项必须带周几', async () => {
    const harness = createHarness();

    await expect(
      harness.routines.createRoutine({ title: '下班跑步', kind: 'routine', cycle: 'weekly' }),
    ).rejects.toThrow();
  });

  it('把每周改成每天后不再带周几', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '下班跑步',
      kind: 'routine',
      cycle: 'weekly',
      cycleWeekday: 3,
    });

    const updated = await harness.routines.updateRoutine(routine.id, { cycle: 'daily' });

    expect(updated.cycle).toBe('daily');
    expect(updated.cycleWeekday).toBeNull();
  });
});

describe('setCycle 改周期', () => {
  it('从每天改成工作日，今天周六的那条当场撤掉', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '写两句', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate('2026-12-12');
    expect((await harness.dayPlans.get('2026-12-12')).entries).toHaveLength(1);

    await harness.routines.setCycle(routine.id, 'weekday', null, '2026-12-12');

    expect((await harness.routines.listRoutines())[0]?.cycle).toBe('weekday');
    expect((await harness.dayPlans.get('2026-12-12')).entries).toHaveLength(0);
  });

  it('改完匹配今天时立刻补进来', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '写两句', kind: 'routine', cycle: 'weekend' });

    await harness.routines.setCycle(routine.id, 'daily', null, '2026-12-12');

    expect((await harness.dayPlans.get('2026-12-12')).entries.map((entry) => entry.taskId)).toEqual([routine.id]);
  });

  it('已经做过的今天记录不撤', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '写两句', kind: 'routine', cycle: 'daily' });
    const plan = await harness.routines.materializeForDate('2026-12-12');
    const entry = plan.entries[0];
    if (entry === undefined) {
      throw new Error('没有投放');
    }
    await harness.dayPlans.save({
      date: '2026-12-12',
      entries: [{ ...entry, completedAt: '2026-12-12T09:00:00.000Z' }],
    });

    await harness.routines.setCycle(routine.id, 'weekday', null, '2026-12-12');

    expect((await harness.dayPlans.get('2026-12-12')).entries).toHaveLength(1);
  });

  it('每周某天带上周几，改回每天则清空周几', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '写两句', kind: 'routine', cycle: 'daily' });

    const weekly = await harness.routines.setCycle(routine.id, 'weekly', 3, '2026-12-12');
    expect(weekly.cycleWeekday).toBe(3);
    expect((await harness.dayPlans.get('2026-12-12')).entries).toHaveLength(0);

    const daily = await harness.routines.setCycle(routine.id, 'daily', 3, '2026-12-12');
    expect(daily.cycleWeekday).toBeNull();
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

describe('skipCounts（FR-34 跳过次数）', () => {
  it('统计窗口内每条固定项被隐藏的次数', async () => {
    const harness = createHarness();
    const a = await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    const b = await harness.routines.createRoutine({ title: '锻炼', kind: 'routine', cycle: 'daily' });
    for (const date of ['2026-12-01', '2026-12-02']) {
      await harness.routines.materializeForDate(date);
      const plan = await harness.dayPlans.get(date);
      for (const item of plan.entries) {
        if (item.taskId === a.id) {
          await harness.today.skipEntry(date, item.id);
        }
      }
    }
    await harness.routines.materializeForDate('2026-12-20');

    const counts = await harness.routines.skipCounts('2026-12-01', '2026-12-20');

    expect(counts.find((item) => item.taskId === a.id)?.count).toBe(2);
    expect(counts.some((item) => item.taskId === b.id)).toBe(false);
  });

  it('收官不丢掉被隐藏的固定项记录', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.reviewNode.runNode('09:00', '2026-12-05');
    const plan = await harness.dayPlans.get('2026-12-05');
    const entry = plan.entries.find((item) => item.taskId === routine.id);
    if (entry === undefined) {
      throw new Error('固定项未投放');
    }
    await harness.today.skipEntry('2026-12-05', entry.id);

    await harness.reviewNode.runNode('22:00', '2026-12-05');

    const after = await harness.dayPlans.get('2026-12-05');
    expect(after.entries.some((item) => item.skippedAt !== null)).toBe(true);
    expect(await harness.today.getToday('2026-12-05')).toHaveLength(0);
  });

  it('收官隐藏固定项不计入手动跳过次数', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    await harness.reviewNode.runNode('09:00', '2026-12-05');
    await harness.reviewNode.runNode('22:00', '2026-12-05');

    const plan = await harness.dayPlans.get('2026-12-05');
    const closed = plan.entries.find((item) => item.taskId === routine.id);
    expect(closed?.closedAt).not.toBeNull();
    expect(closed?.skippedAt).not.toBeNull();
    expect(await harness.routines.skipCounts('2026-12-05', '2026-12-05')).toEqual([]);
  });
});

describe('固定时间', () => {
  it('弹性任务不能设固定时间', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '回邮件', kind: 'flexible' });

    await expect(harness.routines.setFixedTime(task.id, '09:00', '2026-12-12')).rejects.toThrow(ConflictError);
  });

  it('设了时间就把今天的固定项挪到那个点', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '每天喝水', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate('2026-12-12');
    const before = await harness.dayPlans.get('2026-12-12');
    expect(before.entries[0]?.recommendedSlot).toBeNull();

    await harness.routines.setFixedTime(routine.id, '15:00', '2026-12-12');

    const plan = await harness.dayPlans.get('2026-12-12');
    expect(plan.entries[0]?.recommendedSlot).toEqual({ start: '15:00', end: '15:30' });
    expect(plan.entries[0]?.suggestedSlot).toEqual({ start: '15:00', end: '15:30' });
  });

  it('清除固定时间后明天回到自动排布', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '每天喝水', kind: 'routine', cycle: 'daily' });
    await harness.routines.setFixedTime(routine.id, '15:00', '2026-12-12');
    await harness.routines.setFixedTime(routine.id, null, '2026-12-12');

    const stored = await harness.tasks.get(routine.id);
    expect(stored?.fixedTime).toBeNull();
  });
});
