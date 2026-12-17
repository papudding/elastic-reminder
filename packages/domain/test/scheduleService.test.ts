import { describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, todayEntrySchema } from '../src/index.js';
import { createHarness, type Harness } from './harness.js';

// 固定测试日期避开 harness 默认时钟的「今天」，让这些用例只验证排布规则本身。
const DATE = '2026-12-14';

function localDateOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

async function entryIdOf(harness: Harness, title: string): Promise<string> {
  const tasks = await harness.tasks.list();
  const task = tasks.find((item) => item.title === title);
  const plan = await harness.dayPlans.get(DATE);
  const entry = plan.entries.find((item) => item.taskId === task?.id);
  if (entry === undefined) {
    throw new Error(`没有找到「${title}」的今日条目`);
  }
  return entry.id;
}

async function seedTwo(harness: Harness): Promise<void> {
  await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'heavy' });
  await harness.taskPool.createTask({ title: '回消息', kind: 'flexible', weight: 'light' });
  await harness.draw.draw(DATE);
}

describe('recommendSlots（FR-73）', () => {
  it('今天已经过了窗口起点时，新排时段不落到过去', async () => {
    const now = new Date(2026, 11, 11, 16, 0);
    const harness = createHarness([0], undefined, { clockIso: now.toISOString() });
    const today = localDateOf(now);
    await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'medium' });
    await harness.draw.draw(today);

    const plan = await harness.schedule.recommendSlots(today);

    const drawn = plan.entries.find((entry) => entry.source === 'draw');
    expect(drawn?.recommendedSlot).toEqual({ start: '16:00', end: '16:30' });
  });

  it('工作日默认 17:00 收尾，剩下的空档放不下就不排', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'heavy' });
    await harness.dayContext.addBusyBlock(DATE, { start: '09:00', end: '16:30', label: '开会' });
    await harness.draw.draw(DATE);

    const plan = await harness.schedule.recommendSlots(DATE);

    const heavy = await entryIdOf(harness, '写报告');
    // 16:30–17:00 只剩 30 分钟，重任务默认要 60 分钟。
    expect(plan.entries.find((entry) => entry.id === heavy)?.recommendedSlot).toBeNull();
  });

  it('今天排布窗口已经结束时，不再给弹性任务安排过去的时段', async () => {
    const now = new Date(2026, 11, 11, 22, 30);
    const harness = createHarness([0], undefined, { clockIso: now.toISOString() });
    const today = localDateOf(now);
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'medium' });
    await harness.dayPlans.save({
      date: today,
      entries: [
        todayEntrySchema.parse({
          id: 'late-entry',
          date: today,
          taskId: task.id,
          source: 'draw',
          createdAt: '2026-12-11T00:00:00.000Z',
        }),
      ],
    });

    const plan = await harness.schedule.recommendSlots(today);

    expect(plan.entries.find((entry) => entry.id === 'late-entry')?.recommendedSlot).toBeNull();
  });

  it('给今日条目写入建议时段', async () => {
    const harness = createHarness();
    await seedTwo(harness);

    const plan = await harness.schedule.recommendSlots(DATE);

    const heavy = await entryIdOf(harness, '写报告');
    const light = await entryIdOf(harness, '回消息');
    const slotOf = (id: string) => plan.entries.find((entry) => entry.id === id)?.recommendedSlot;
    expect(slotOf(heavy)).toEqual({ start: '09:00', end: '10:00' });
    expect(slotOf(light)).toEqual({ start: '10:00', end: '10:15' });
  });

  it('设了固定时间的固定项优先排入', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({
      title: '拉伸',
      kind: 'routine',
      cycle: 'daily',
      fixedTime: '09:00',
    });
    await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'heavy' });
    await harness.routines.materializeForDate(DATE);
    await harness.draw.draw(DATE);

    const plan = await harness.schedule.recommendSlots(DATE);

    const routine = await entryIdOf(harness, '拉伸');
    const heavy = await entryIdOf(harness, '写报告');
    const routineSlot = plan.entries.find((entry) => entry.id === routine)?.recommendedSlot;
    const heavySlot = plan.entries.find((entry) => entry.id === heavy)?.recommendedSlot;
    expect(routineSlot).toEqual({ start: '09:00', end: '09:30' });
    expect(heavySlot).toEqual({ start: '09:30', end: '10:30' });
  });

  it('固定时间被清掉后，旧时段不用重排也会消失', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '拉伸',
      kind: 'routine',
      cycle: 'daily',
      fixedTime: '09:00',
    });
    await harness.routines.materializeForDate(DATE);
    await harness.schedule.recommendSlots(DATE);
    const entryId = await entryIdOf(harness, '拉伸');
    expect(
      (await harness.schedule.recommendSlots(DATE)).entries.find((entry) => entry.id === entryId)?.recommendedSlot,
    ).toEqual({ start: '09:00', end: '09:30' });

    await harness.routines.setFixedTime(routine.id, null, DATE);
    const plan = await harness.schedule.recommendSlots(DATE);
    expect(plan.entries.find((entry) => entry.id === entryId)?.recommendedSlot).toBeNull();
  });

  it('没设固定时间的固定项不排时段', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '喝水', kind: 'routine', cycle: 'daily' });
    await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'heavy' });
    await harness.routines.materializeForDate(DATE);
    await harness.draw.draw(DATE);

    const plan = await harness.schedule.recommendSlots(DATE);

    const routine = await entryIdOf(harness, '喝水');
    const heavy = await entryIdOf(harness, '写报告');
    expect(plan.entries.find((entry) => entry.id === routine)?.recommendedSlot).toBeNull();
    expect(plan.entries.find((entry) => entry.id === heavy)?.recommendedSlot).toEqual({
      start: '09:00',
      end: '10:00',
    });
  });

  it('避开忙碌时段', async () => {
    const harness = createHarness();
    await seedTwo(harness);
    await harness.dayContext.addBusyBlock(DATE, { start: '09:00', end: '10:30', label: '开会' });

    const plan = await harness.schedule.recommendSlots(DATE);

    const heavy = await entryIdOf(harness, '写报告');
    expect(plan.entries.find((entry) => entry.id === heavy)?.recommendedSlot).toEqual({
      start: '10:30',
      end: '11:30',
    });
  });

  it('AI 留下的午休时段会被清掉并按当前设置重排', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'medium' });
    await harness.dayPlans.save({
      date: DATE,
      entries: [
        todayEntrySchema.parse({
          id: 'ai-lunch',
          date: DATE,
          taskId: task.id,
          source: 'draw',
          recommendedSlot: { start: '13:00', end: '14:00' },
          aiReason: '午后较长空闲段',
          createdAt: '2026-12-14T00:00:00.000Z',
        }),
      ],
    });

    const plan = await harness.schedule.recommendSlots(DATE);
    const slot = plan.entries.find((entry) => entry.id === 'ai-lunch')?.recommendedSlot ?? null;

    expect(slot).not.toBeNull();
    if (slot !== null) {
      expect(slot.start >= '14:00' || slot.end <= '12:00').toBe(true);
    }
  });

  it('用户手动改到午休的时段保留，不自动清掉', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '写报告', kind: 'flexible', weight: 'medium' });
    await harness.dayPlans.save({
      date: DATE,
      entries: [
        todayEntrySchema.parse({
          id: 'manual-lunch',
          date: DATE,
          taskId: task.id,
          source: 'draw',
          recommendedSlot: { start: '13:00', end: '14:00' },
          suggestedSlot: { start: '09:00', end: '09:30' },
          createdAt: '2026-12-14T00:00:00.000Z',
        }),
      ],
    });

    const plan = await harness.schedule.recommendSlots(DATE);

    expect(plan.entries.find((entry) => entry.id === 'manual-lunch')?.recommendedSlot).toEqual({
      start: '13:00',
      end: '14:00',
    });
  });

  it('手动调整过的条目不被重排覆盖，新条目避开它', async () => {
    const harness = createHarness();
    await seedTwo(harness);
    await harness.schedule.recommendSlots(DATE);
    const heavy = await entryIdOf(harness, '写报告');
    await harness.today.setEntrySlot(DATE, heavy, { start: '15:00', end: '16:00' });
    await harness.taskPool.createTask({ title: '新任务', kind: 'flexible', weight: 'light' });
    await harness.draw.draw(DATE);

    const plan = await harness.schedule.recommendSlots(DATE);

    const fresh = await entryIdOf(harness, '新任务');
    expect(plan.entries.find((entry) => entry.id === heavy)?.recommendedSlot).toEqual({
      start: '15:00',
      end: '16:00',
    });
    const freshSlot = plan.entries.find((entry) => entry.id === fresh)?.recommendedSlot ?? null;
    expect(freshSlot).not.toBeNull();
    if (freshSlot !== null) {
      expect(freshSlot.start >= '16:00' || freshSlot.end <= '15:00').toBe(true);
    }
  });

  it('没有待排条目时不动计划', async () => {
    const harness = createHarness();
    await seedTwo(harness);
    const first = await harness.schedule.recommendSlots(DATE);

    const second = await harness.schedule.recommendSlots(DATE);

    expect(second).toEqual(first);
  });
});

describe('setEntrySlot（FR-74）', () => {
  it('写入手动时段后保留', async () => {
    const harness = createHarness();
    await seedTwo(harness);
    const heavy = await entryIdOf(harness, '写报告');

    await harness.today.setEntrySlot(DATE, heavy, { start: '20:00', end: '21:00' });

    const plan = await harness.dayPlans.get(DATE);
    expect(plan.entries.find((entry) => entry.id === heavy)?.recommendedSlot).toEqual({
      start: '20:00',
      end: '21:00',
    });
  });

  it('忽略后不再自动排入', async () => {
    const harness = createHarness();
    await seedTwo(harness);
    const heavy = await entryIdOf(harness, '写报告');

    await harness.today.setEntrySlot(DATE, heavy, null);
    const plan = await harness.schedule.recommendSlots(DATE);

    const entry = plan.entries.find((item) => item.id === heavy);
    expect(entry?.recommendedSlot).toBeNull();
    expect(entry?.slotIgnored).toBe(true);
  });

  it('结束时间必须晚于开始时间', async () => {
    const harness = createHarness();
    await seedTwo(harness);
    const heavy = await entryIdOf(harness, '写报告');

    await expect(
      harness.today.setEntrySlot(DATE, heavy, { start: '10:00', end: '10:00' }),
    ).rejects.toThrow(ConflictError);
  });

  it('未知条目报错', async () => {
    const harness = createHarness();
    await seedTwo(harness);

    await expect(
      harness.today.setEntrySlot(DATE, 'missing', { start: '10:00', end: '11:00' }),
    ).rejects.toThrow(NotFoundError);
  });

  it('FR-73：前几天的时长调整会放宽默认档位', async () => {
    const harness = createHarness();
    const seed = await harness.taskPool.createTask({ title: '晨间整理', kind: 'flexible', weight: 'light' });
    for (const date of ['2026-12-08', '2026-12-09', '2026-12-10']) {
      await harness.dayPlans.save({
        date,
        entries: [
          todayEntrySchema.parse({
            id: `${date}-seed`,
            date,
            taskId: seed.id,
            source: 'draw',
            suggestedSlot: { start: '09:00', end: '09:15' },
            recommendedSlot: { start: '09:00', end: '09:45' },
            createdAt: `${date}T00:00:00.000Z`,
          }),
        ],
      });
    }
    await harness.taskPool.createTask({ title: '回消息', kind: 'flexible', weight: 'light' });
    await harness.draw.draw(DATE);

    const plan = await harness.schedule.recommendSlots(DATE);

    const light = await entryIdOf(harness, '回消息');
    const slot = plan.entries.find((entry) => entry.id === light)?.recommendedSlot;
    const minutes =
      slot === null || slot === undefined
        ? 0
        : Number(slot.end.slice(0, 2)) * 60 + Number(slot.end.slice(3)) -
          (Number(slot.start.slice(0, 2)) * 60 + Number(slot.start.slice(3)));
    // 默认 15 分钟被三条约 3 倍的样本拉到 2 倍上限，取整后 30 分钟。
    expect(minutes).toBe(30);
  });

  it('FR-73：排布时把当时给的时段一起记下，之后才知道用户改没改', async () => {
    const harness = createHarness();
    await seedTwo(harness);

    const plan = await harness.schedule.recommendSlots(DATE);

    for (const entry of plan.entries) {
      expect(entry.suggestedSlot).toEqual(entry.recommendedSlot);
    }
  });
});
