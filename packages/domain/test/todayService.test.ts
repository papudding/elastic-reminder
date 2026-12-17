import { describe, expect, it } from 'vitest';
import { ConflictError, taskSchema, TodayService } from '../src/index.js';
import { createHarness } from './harness.js';

const DATE = '2026-12-11';

describe('getToday', () => {
  it('固定项置顶，已完成的条目不再展示', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    const flexible = await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.routines.materializeForDate(DATE);
    const drawn = await harness.draw.draw(DATE);

    const before = await harness.today.getToday(DATE);
    expect(before.map((item) => item.entry.source)).toEqual(['routine', 'draw']);

    await harness.today.completeEntry(DATE, before[0]?.entry.id ?? '');
    const after = await harness.today.getToday(DATE);

    expect(after).toHaveLength(1);
    expect(after[0]?.task.id).toBe(flexible.id);
    expect(drawn.entries).toHaveLength(1);
    expect(routine.status).toBe('pool');
  });

  it('只按批取任务，不再逐条查（避免 N+1）', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    await harness.routines.materializeForDate(DATE);
    await harness.draw.draw(DATE);

    let gets = 0;
    let batches = 0;
    const service = new TodayService({
      dayPlans: harness.dayPlans,
      clock: harness.clock,
      ids: harness.ids,
      tasks: {
        get: async (id: string) => {
          gets += 1;
          return harness.tasks.get(id);
        },
        listByIds: async (ids: string[]) => {
          batches += 1;
          return harness.tasks.listByIds(ids);
        },
        list: (filter) => harness.tasks.list(filter),
        insert: (task) => harness.tasks.insert(task),
        update: (task) => harness.tasks.update(task),
        remove: (id) => harness.tasks.remove(id),
      },
    });

    const items = await service.getToday(DATE);

    expect(items.length).toBeGreaterThan(0);
    expect(routine.id).toBe(items[0]?.task.id);
    expect(gets).toBe(0);
    expect(batches).toBeLessThanOrEqual(2);
  });
});

describe('completeEntry', () => {
  it('进度未满不能完成', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE);

    await expect(harness.today.completeEntry(DATE, drawn.entries[0]?.id ?? '')).rejects.toThrow(ConflictError);
  });

  it('进度做满后完成并归档，不再出现在今日列表', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE);
    await harness.taskPool.setProgress(task.id, 100);

    await harness.today.completeEntry(DATE, drawn.entries[0]?.id ?? '');

    expect((await harness.tasks.get(task.id))?.status).toBe('archived');
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });

  it('固定项勾完即消失，任务本身保持可再次投放', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    const plan = await harness.routines.materializeForDate(DATE);

    await harness.today.completeEntry(DATE, plan.entries[0]?.id ?? '');

    expect((await harness.tasks.get(routine.id))?.status).toBe('pool');
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });
});

describe('recycleUnfinished', () => {
  it('未完成的带进度回库，已完成的条目保留', async () => {
    const harness = createHarness();
    const first = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const second = await harness.taskPool.createTask({ title: '整理房间', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE, { count: 2 });
    await harness.taskPool.setProgress(first.id, 40);
    await harness.taskPool.setProgress(second.id, 100);
    const secondEntry = drawn.entries.find((entry) => entry.taskId === second.id);
    await harness.today.completeEntry(DATE, secondEntry?.id ?? '');

    const recycled = await harness.today.recycleUnfinished(DATE);

    expect(recycled.map((task) => task.id)).toEqual([first.id]);
    expect(recycled[0]?.status).toBe('pool');
    expect(recycled[0]?.progress).toBe(40);
    const plan = await harness.dayPlans.get(DATE);
    expect(plan.entries).toHaveLength(1);
    expect(plan.entries[0]?.completedAt).not.toBeNull();
  });

  it('固定项条目在今日结束时保留但不再可见', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate(DATE);

    await harness.today.recycleUnfinished(DATE);

    const plan = await harness.dayPlans.get(DATE);
    expect(plan.entries).toHaveLength(1);
    expect(plan.entries[0]?.skippedAt).not.toBeNull();
    expect(plan.entries[0]?.closedAt).not.toBeNull();
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });
});

describe('syncTodayStatus（清单与状态的兜底对账）', () => {
  it('清单里有条目、状态还写着在库时，归位成今天', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '填 ITKPI', kind: 'flexible' });
    await harness.draw.drawSpecific(DATE, task.id);
    // 旧版本「约期任务当天进清单」只写条目、不改状态，留下的就是这种数据。
    await harness.tasks.update(taskSchema.parse({ ...task, status: 'pool' }));

    const result = await harness.today.syncTodayStatus(DATE);

    expect(result).toEqual({ returned: 0, promoted: 1 });
    expect((await harness.taskPool.getTask(task.id)).status).toBe('today');
  });

  it('固定项条目不算把任务归位成今天', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate(DATE);

    const result = await harness.today.syncTodayStatus(DATE);

    expect(result.promoted).toBe(0);
    expect((await harness.taskPool.getTask(routine.id)).status).toBe('pool');
  });

  it('已经完成的条目不会把归档后放回库的任务拉进今天', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const entry = await harness.draw.drawSpecific(DATE, task.id);
    await harness.taskPool.setProgress(task.id, 100);
    await harness.today.completeEntry(DATE, entry.id);
    await harness.taskPool.restoreTask(task.id);

    const result = await harness.today.syncTodayStatus(DATE);

    expect(result.promoted).toBe(0);
    expect((await harness.taskPool.getTask(task.id)).status).toBe('pool');
  });
});

describe('returnToPool', () => {
  it('手动放回库里，任务回到在库状态', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE);

    const returned = await harness.today.returnToPool(DATE, drawn.entries[0]?.id ?? '');

    expect(returned.status).toBe('pool');
    expect((await harness.tasks.get(task.id))?.status).toBe('pool');
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
  });

  it('FR-70：放回库里的那条记下负反馈时间', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE);
    expect((await harness.tasks.get(task.id))?.lastRejectedAt).toBeNull();

    await harness.today.returnToPool(DATE, drawn.entries[0]?.id ?? '');

    expect((await harness.tasks.get(task.id))?.lastRejectedAt).toBe('2026-12-11T01:00:00.000Z');
  });
});

describe('replaceEntry', () => {
  it('把今日的一条任务换成库里的另一条', async () => {
    const harness = createHarness();
    const first = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const second = await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE, { count: 1 });
    const entry = drawn.entries[0];
    const inToday = entry?.taskId === first.id ? first : second;
    const inPool = entry?.taskId === first.id ? second : first;

    const plan = await harness.today.replaceEntry(DATE, entry?.id ?? '', inPool.id);

    expect(plan.entries).toHaveLength(1);
    expect(plan.entries[0]?.taskId).toBe(inPool.id);
    expect((await harness.tasks.get(inToday.id))?.status).toBe('pool');
    expect((await harness.tasks.get(inPool.id))?.status).toBe('today');
  });

  it('FR-70：被换掉的那条记上负反馈，换进来的不算', async () => {
    const harness = createHarness();
    const first = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'light' });
    const second = await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE, { count: 1 });
    const entry = drawn.entries[0];
    const inToday = entry?.taskId === first.id ? first : second;
    const inPool = entry?.taskId === first.id ? second : first;

    await harness.today.replaceEntry(DATE, entry?.id ?? '', inPool.id);

    expect((await harness.tasks.get(inToday.id))?.lastRejectedAt).toBe('2026-12-11T01:00:00.000Z');
    expect((await harness.tasks.get(inPool.id))?.lastRejectedAt).toBeNull();
  });

  it('固定项不能被替换', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    const plan = await harness.routines.materializeForDate(DATE);
    const flexible = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    await expect(
      harness.today.replaceEntry(DATE, plan.entries[0]?.id ?? '', flexible.id),
    ).rejects.toThrow(ConflictError);
  });
});

describe('skipEntry（FR-34 隐藏今日固定项）', () => {
  it('隐藏后今日不展示，重新投放也不会回来，任务本身不受影响', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({ title: '背单词', kind: 'routine', cycle: 'daily' });
    const plan = await harness.routines.materializeForDate(DATE);
    const entry = plan.entries[0];

    await harness.today.skipEntry(DATE, entry?.id ?? '');

    expect(await harness.today.getToday(DATE)).toHaveLength(0);
    await harness.routines.materializeForDate(DATE);
    expect(await harness.today.getToday(DATE)).toHaveLength(0);
    expect((await harness.tasks.get(routine.id))?.status).toBe('pool');
  });

  it('弹性任务条目不能隐藏', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });
    const drawn = await harness.draw.draw(DATE);

    await expect(
      harness.today.skipEntry(DATE, drawn.entries[0]?.id ?? ''),
    ).rejects.toThrow(ConflictError);
  });
});

describe('revertEntry（误点打卡）', () => {
  it('固定项打卡可以撤销，条目回到清单', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '喝水', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate(DATE);
    const entry = (await harness.today.getToday(DATE))[0];
    if (entry === undefined) {
      throw new Error('没有拿到今天的条目');
    }

    await harness.today.completeEntry(DATE, entry.entry.id);
    expect((await harness.today.getToday(DATE))[0]?.entry.completedAt).not.toBeNull();

    await harness.today.revertEntry(DATE, entry.entry.id);
    const after = await harness.today.getToday(DATE);
    expect(after[0]?.entry.completedAt).toBeNull();
  });

  it('没打卡的条目不能撤销', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '喝水', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate(DATE);
    const entry = (await harness.today.getToday(DATE))[0];
    if (entry === undefined) {
      throw new Error('没有拿到今天的条目');
    }
    await expect(harness.today.revertEntry(DATE, entry.entry.id)).rejects.toThrow();
  });
});

describe('completedRoutines', () => {
  it('只列今天打过卡的固定项', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '喝水', kind: 'routine', cycle: 'daily' });
    await harness.routines.materializeForDate(DATE);
    const entry = (await harness.today.getToday(DATE))[0];
    if (entry === undefined) {
      throw new Error('没有拿到今天的条目');
    }
    await harness.today.completeEntry(DATE, entry.entry.id);
    const done = await harness.today.completedRoutines(DATE);
    expect(done.map((item) => item.task.title)).toEqual(['喝水']);
    await harness.today.revertEntry(DATE, entry.entry.id);
    expect(await harness.today.completedRoutines(DATE)).toHaveLength(0);
  });
});
