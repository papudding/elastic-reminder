import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import {
  classifyRoutineEntry,
  parseRoutineCheckinWindowDays,
  routineCheckinWindow,
  summarizeRoutineCheckins,
  type DayPlan,
  type Task,
  type TodayEntry,
} from '../src/index.js';
import { createHarness } from './harness.js';
import { makeTask } from './helpers.js';

const BASE = '2026-12-11T09:00:00.000Z';

function entry(overrides: Partial<TodayEntry> & { date: string; source: TodayEntry['source'] }): TodayEntry {
  return {
    id: `e-${overrides.date}-${overrides.source}-${Math.random().toString(16).slice(2)}`,
    taskId: 'task-a',
    order: 0,
    recommendedSlot: null,
    suggestedSlot: null,
    completedAt: null,
    skippedAt: null,
    closedAt: null,
    slotIgnored: false,
    aiReason: '',
    createdAt: BASE,
    ...overrides,
  };
}

function routineTask(overrides: Partial<Task> & { id: string }): Task {
  return makeTask({ title: overrides.id, kind: 'routine', ...overrides });
}

function plansFrom(entries: TodayEntry[]): DayPlan[] {
  const byDate = new Map<string, TodayEntry[]>();
  for (const item of entries) {
    const list = byDate.get(item.date) ?? [];
    list.push(item);
    byDate.set(item.date, list);
  }
  return [...byDate.entries()].map(([date, list]) => ({ date, entries: list }));
}

function firstZodMessage(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ZodError);
    return (error as ZodError).issues[0]?.message ?? '';
  }
  throw new Error('预期抛出 ZodError');
}

describe('routineCheckinWindow（窗口与入参校验）', () => {
  it('近 7 天与近 30 天窗口含首尾，跨月跨年按自然日计算', () => {
    expect(routineCheckinWindow('2026-12-31', 7)).toEqual({ from: '2026-12-25', to: '2026-12-31' });
    expect(routineCheckinWindow('2026-12-31', 30)).toEqual({ from: '2026-12-02', to: '2026-12-31' });
    expect(routineCheckinWindow('2026-12-26', 7)).toEqual({ from: '2026-12-20', to: '2026-12-26' });
  });

  it('非法日期与非法范围抛 ZodError 且文案固定', () => {
    expect(firstZodMessage(() => routineCheckinWindow('2026/12/26', 7))).toBe('日期需为 YYYY-MM-DD');
    expect(firstZodMessage(() => routineCheckinWindow('2026-02-30', 7))).toBe('日期不存在');
    expect(firstZodMessage(() => parseRoutineCheckinWindowDays(0))).toBe('统计范围只能为 7 天或 30 天');
    expect(firstZodMessage(() => parseRoutineCheckinWindowDays(14))).toBe('统计范围只能为 7 天或 30 天');
    expect(parseRoutineCheckinWindowDays(7)).toBe(7);
    expect(parseRoutineCheckinWindowDays(30)).toBe(30);
  });
});

describe('classifyRoutineEntry（R-04 状态判定）', () => {
  it('completedAt 优先于跳过与收官', () => {
    const item = entry({
      date: '2026-12-23',
      source: 'routine',
      completedAt: '2026-12-23T00:15:00.000Z',
      skippedAt: '2026-12-23T01:00:00.000Z',
      closedAt: '2026-12-23T02:00:00.000Z',
    });
    expect(classifyRoutineEntry(item, '2026-12-26')).toBe('completed');
  });

  it('skippedAt 有值且未收官判已跳过；已收官的跳过残留判未打卡', () => {
    const skipped = entry({
      date: '2026-12-25',
      source: 'routine',
      skippedAt: '2026-12-25T10:00:00.000Z',
    });
    expect(classifyRoutineEntry(skipped, '2026-12-26')).toBe('skipped');

    const closedSkipped = entry({
      date: '2026-12-25',
      source: 'routine',
      skippedAt: '2026-12-25T10:00:00.000Z',
      closedAt: '2026-12-25T12:00:00.000Z',
    });
    expect(classifyRoutineEntry(closedSkipped, '2026-12-26')).toBe('missed');
    expect(classifyRoutineEntry({ ...closedSkipped, date: '2026-12-26' }, '2026-12-26')).toBe('missed');
  });

  it('今天未打卡且未收官判今日待打卡；今天已收官判未打卡', () => {
    const pending = entry({ date: '2026-12-26', source: 'routine' });
    expect(classifyRoutineEntry(pending, '2026-12-26')).toBe('pending');

    const closedToday = entry({
      date: '2026-12-26',
      source: 'routine',
      closedAt: '2026-12-26T12:00:00.000Z',
    });
    expect(classifyRoutineEntry(closedToday, '2026-12-26')).toBe('missed');
  });

  it('过去日期未完成（无论是否收官）判未打卡', () => {
    const openPast = entry({ date: '2026-12-24', source: 'routine' });
    const closedPast = entry({
      date: '2026-12-24',
      source: 'routine',
      closedAt: '2026-12-24T12:00:00.000Z',
    });
    expect(classifyRoutineEntry(openPast, '2026-12-26')).toBe('missed');
    expect(classifyRoutineEntry(closedPast, '2026-12-26')).toBe('missed');
  });
});

describe('summarizeRoutineCheckins（汇总与明细口径）', () => {
  const today = '2026-12-26';

  it('4 类明细状态与逐日明细倒序（D-01）', () => {
    const task = routineTask({ id: 'task-a', title: '固定项 A' });
    const entries = [
      entry({
        id: 'e-completed',
        date: '2026-12-23',
        source: 'routine',
        taskId: 'task-a',
        completedAt: '2026-12-23T00:15:00.000Z',
      }),
      entry({
        id: 'e-missed',
        date: '2026-12-24',
        source: 'routine',
        taskId: 'task-a',
        closedAt: '2026-12-24T12:00:00.000Z',
      }),
      entry({
        id: 'e-skipped',
        date: '2026-12-25',
        source: 'routine',
        taskId: 'task-a',
        skippedAt: '2026-12-25T10:00:00.000Z',
      }),
      entry({ id: 'e-pending', date: '2026-12-26', source: 'routine', taskId: 'task-a' }),
    ];

    const report = summarizeRoutineCheckins(plansFrom(entries), [task], today, 7);

    expect(report.summaries).toEqual([
      {
        taskId: 'task-a',
        title: '固定项 A',
        dueDays: 4,
        completedDays: 1,
        missedDays: 3,
        completionRate: 25,
        todayStatus: 'pending',
      },
    ]);
    expect(report.details.map((item) => [item.date, item.status, item.completedAt])).toEqual([
      ['2026-12-26', 'pending', null],
      ['2026-12-25', 'skipped', null],
      ['2026-12-24', 'missed', null],
      ['2026-12-23', 'completed', '2026-12-23T00:15:00.000Z'],
    ]);
    expect(report.details.map((item) => item.title)).toEqual(['固定项 A', '固定项 A', '固定项 A', '固定项 A']);
    expect(report.details[0]?.entryId).toBe('e-pending');
  });

  it('汇总指标与打卡率四舍五入（2/3、1/3、5/6、1/6、0/1、3/3）', () => {
    const tasks = [
      routineTask({ id: 't-3', title: '三分之二' }),
      routineTask({ id: 't-1', title: '三分之一' }),
      routineTask({ id: 't-5', title: '六分之五' }),
      routineTask({ id: 't-6', title: '六分之一' }),
      routineTask({ id: 't-0', title: '零' }),
      routineTask({ id: 't-full', title: '全勤' }),
    ];
    const completed = (taskId: string, date: string) =>
      entry({
        id: `e-${taskId}-${date}`,
        date,
        source: 'routine',
        taskId,
        completedAt: `${date}T00:00:00.000Z`,
      });
    const missed = (taskId: string, date: string) =>
      entry({ id: `e-${taskId}-${date}`, date, source: 'routine', taskId });
    const entries = [
      completed('t-3', '2026-12-24'),
      completed('t-3', '2026-12-25'),
      missed('t-3', '2026-12-26'),
      completed('t-1', '2026-12-24'),
      missed('t-1', '2026-12-25'),
      missed('t-1', '2026-12-26'),
      ...['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((date) =>
        completed('t-5', date),
      ),
      missed('t-5', '2026-12-26'),
      completed('t-6', '2026-12-24'),
      ...['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25', '2026-12-26'].map((date) =>
        missed('t-6', date),
      ),
      missed('t-0', '2026-12-26'),
      ...['2026-12-24', '2026-12-25', '2026-12-26'].map((date) => completed('t-full', date)),
    ];

    const report = summarizeRoutineCheckins(plansFrom(entries), tasks, today, 7);
    const rates = Object.fromEntries(report.summaries.map((item) => [item.taskId, item.completionRate]));

    expect(rates).toEqual({ 't-0': 0, 't-1': 33, 't-3': 67, 't-5': 83, 't-6': 17, 't-full': 100 });
    const skippedSummary = summarizeRoutineCheckins(
      plansFrom([
        entry({
          id: 'e-skip',
          date: '2026-12-26',
          source: 'routine',
          taskId: 't-skip',
          skippedAt: '2026-12-26T10:00:00.000Z',
        }),
      ]),
      [routineTask({ id: 't-skip' })],
      today,
      7,
    );
    expect(skippedSummary.summaries[0]).toMatchObject({
      dueDays: 1,
      completedDays: 0,
      missedDays: 1,
      completionRate: 0,
      todayStatus: 'skipped',
    });
    expect(skippedSummary.details[0]?.status).toBe('skipped');
  });

  it('今日状态 5 值；今天未投放不计入空态（D-05）', () => {
    const tasks = [
      routineTask({ id: 't-completed', title: '已打卡项' }),
      routineTask({ id: 't-skipped', title: '已跳过项' }),
      routineTask({ id: 't-pending', title: '待打卡项' }),
      routineTask({ id: 't-missed', title: '未打卡项' }),
      routineTask({ id: 't-not', title: '今日未投放项' }),
    ];
    const entries = [
      entry({
        id: 'e-c',
        date: today,
        source: 'routine',
        taskId: 't-completed',
        completedAt: `${today}T00:00:00.000Z`,
      }),
      entry({ id: 'e-s', date: today, source: 'routine', taskId: 't-skipped', skippedAt: `${today}T01:00:00.000Z` }),
      entry({ id: 'e-p', date: today, source: 'routine', taskId: 't-pending' }),
      entry({ id: 'e-m', date: today, source: 'routine', taskId: 't-missed', closedAt: `${today}T12:00:00.000Z` }),
      entry({ id: 'e-n', date: '2026-12-23', source: 'routine', taskId: 't-not' }),
    ];

    const report = summarizeRoutineCheckins(plansFrom(entries), tasks, today, 7);
    const statuses = Object.fromEntries(report.summaries.map((item) => [item.taskId, item.todayStatus]));

    expect(statuses).toEqual({
      't-completed': 'completed',
      't-skipped': 'skipped',
      't-pending': 'pending',
      't-missed': 'missed',
      't-not': 'not_scheduled',
    });
    expect(report.details.filter((item) => item.taskId === 't-not')).toEqual([
      {
        date: '2026-12-23',
        taskId: 't-not',
        title: '今日未投放项',
        status: 'missed',
        entryId: 'e-n',
        completedAt: null,
      },
    ]);
  });

  it('窗口边界、来源过滤与未投放日期排除（D-03、D-05）', () => {
    const task = routineTask({ id: 'task-a', title: '固定项 A' });
    const entries = [
      entry({ id: 'e-before-7', date: '2026-12-24', source: 'routine', taskId: 'task-a' }),
      entry({ id: 'e-start-7', date: '2026-12-25', source: 'routine', taskId: 'task-a' }),
      entry({ id: 'e-today', date: '2026-12-31', source: 'routine', taskId: 'task-a' }),
      entry({ id: 'e-after', date: '2027-01-01', source: 'routine', taskId: 'task-a' }),
      entry({ id: 'e-before-30', date: '2026-12-01', source: 'routine', taskId: 'task-a' }),
      entry({ id: 'e-start-30', date: '2026-12-02', source: 'routine', taskId: 'task-a' }),
      entry({ id: 'e-draw', date: '2026-12-28', source: 'draw', taskId: 'task-a' }),
      entry({ id: 'e-manual', date: '2026-12-29', source: 'manual', taskId: 'task-a' }),
    ];

    const week = summarizeRoutineCheckins(plansFrom(entries), [task], '2026-12-31', 7);
    expect(week.from).toBe('2026-12-25');
    expect(week.details.map((item) => item.date)).toEqual(['2026-12-31', '2026-12-25']);
    expect(week.summaries[0]?.dueDays).toBe(2);

    const month = summarizeRoutineCheckins(plansFrom(entries), [task], '2026-12-31', 30);
    expect(month.from).toBe('2026-12-02');
    expect(month.details.map((item) => item.date)).toEqual(['2026-12-31', '2026-12-25', '2026-12-24', '2026-12-02']);
    expect(month.summaries[0]?.dueDays).toBe(4);
  });

  it('同日重复条目按状态优先级、createdAt、id 码点选唯一代表（D-04）', () => {
    const task = routineTask({ id: 'task-a', title: '固定项 A' });
    const entries = [
      entry({ id: 'e-missed', date: today, source: 'routine', taskId: 'task-a' }),
      entry({ id: 'e-pending', date: today, source: 'routine', taskId: 'task-a' }),
      entry({
        id: 'e-skipped',
        date: today,
        source: 'routine',
        taskId: 'task-a',
        skippedAt: `${today}T01:00:00.000Z`,
      }),
      entry({
        id: 'e-completed',
        date: today,
        source: 'routine',
        taskId: 'task-a',
        completedAt: '2026-12-26T00:15:00.000Z',
      }),
    ];

    const priorityReport = summarizeRoutineCheckins(plansFrom(entries), [task], today, 7);
    expect(priorityReport.summaries[0]).toMatchObject({
      dueDays: 1,
      completedDays: 1,
      missedDays: 0,
      completionRate: 100,
    });
    expect(priorityReport.details).toHaveLength(1);
    expect(priorityReport.details[0]).toMatchObject({
      entryId: 'e-completed',
      status: 'completed',
      completedAt: '2026-12-26T00:15:00.000Z',
    });

    const sameStatus = [
      entry({
        id: 'e-late',
        date: today,
        source: 'routine',
        taskId: 'task-a',
        completedAt: '2026-12-26T08:15:00.000Z',
        createdAt: '2026-12-26T02:00:00.000Z',
      }),
      entry({
        id: 'e-early',
        date: today,
        source: 'routine',
        taskId: 'task-a',
        completedAt: '2026-12-26T09:15:00.000Z',
        createdAt: '2026-12-26T01:00:00.000Z',
      }),
    ];
    const earlyReport = summarizeRoutineCheckins(plansFrom(sameStatus), [task], today, 7);
    expect(earlyReport.details[0]?.entryId).toBe('e-early');

    const sameCreatedAt = [
      entry({
        id: 'e-2',
        date: today,
        source: 'routine',
        taskId: 'task-a',
        createdAt: '2026-12-26T01:00:00.000Z',
      }),
      entry({
        id: 'e-10',
        date: today,
        source: 'routine',
        taskId: 'task-a',
        createdAt: '2026-12-26T01:00:00.000Z',
      }),
    ];
    const codePointReport = summarizeRoutineCheckins(plansFrom(sameCreatedAt), [task], today, 7);
    expect(codePointReport.details[0]?.entryId).toBe('e-10');
  });

  it('任务存在性过滤与空窗口（D-06、D-08）', () => {
    const task = routineTask({ id: 'task-a', title: '固定项 A' });
    const entries = [
      entry({ id: 'e-orphan', date: today, source: 'routine', taskId: 'task-gone' }),
      entry({ id: 'e-valid', date: today, source: 'routine', taskId: 'task-a' }),
    ];
    const report = summarizeRoutineCheckins(plansFrom(entries), [task], today, 7);
    expect(report.summaries.map((item) => item.taskId)).toEqual(['task-a']);
    expect(report.details.map((item) => item.entryId)).toEqual(['e-valid']);

    const orphanOnly = summarizeRoutineCheckins(plansFrom([entries[0]!]), [task], today, 7);
    expect(orphanOnly.summaries).toEqual([]);
    expect(orphanOnly.details).toEqual([]);

    const empty = summarizeRoutineCheckins([], [], today, 7);
    expect(empty).toEqual({
      today,
      from: '2026-12-20',
      to: '2026-12-26',
      windowDays: 7,
      summaries: [],
      details: [],
    });
  });

  it('汇总与明细排序按任务 order、createdAt、taskId 码点（D-09）', () => {
    const tasks = [
      routineTask({ id: 't-b', title: '中', order: 1, createdAt: '2026-12-01T00:00:00.000Z' }),
      routineTask({ id: 't-a', title: '一', order: 1, createdAt: '2026-12-01T00:00:00.000Z' }),
      routineTask({ id: 't-c', title: '二', order: 1, createdAt: '2026-12-02T00:00:00.000Z' }),
      routineTask({ id: 't-d', title: '零', order: 0, createdAt: '2026-12-03T00:00:00.000Z' }),
      routineTask({ id: 't-empty', title: '不出现', order: 0 }),
    ];
    const entries = tasks
      .filter((task) => task.id !== 't-empty')
      .flatMap((task) => [
        entry({ id: `e-${task.id}-25`, date: '2026-12-25', source: 'routine', taskId: task.id }),
        entry({ id: `e-${task.id}-26`, date: '2026-12-26', source: 'routine', taskId: task.id }),
      ]);

    const report = summarizeRoutineCheckins(plansFrom(entries), tasks, today, 7);

    expect(report.summaries.map((item) => item.taskId)).toEqual(['t-d', 't-a', 't-b', 't-c']);
    expect(report.details.map((item) => `${item.date}:${item.taskId}`)).toEqual([
      '2026-12-26:t-d',
      '2026-12-26:t-a',
      '2026-12-26:t-b',
      '2026-12-26:t-c',
      '2026-12-25:t-d',
      '2026-12-25:t-a',
      '2026-12-25:t-b',
      '2026-12-25:t-c',
    ]);
  });
});

describe('StatsService.routineCheckins（落地到仓储与只读约束）', () => {
  const today = '2026-12-26';

  it('读取计划与任务并返回报告（四类状态、跳过与待打卡）', async () => {
    const harness = createHarness();
    await harness.tasks.insert(routineTask({ id: 'task-a', title: '固定项 A' }));
    await harness.dayPlans.save({
      date: '2026-12-23',
      entries: [
        entry({
          id: 'e-done',
          date: '2026-12-23',
          source: 'routine',
          taskId: 'task-a',
          completedAt: '2026-12-23T00:15:00.000Z',
        }),
      ],
    });
    await harness.dayPlans.save({
      date: '2026-12-25',
      entries: [
        entry({
          id: 'e-skip',
          date: '2026-12-25',
          source: 'routine',
          taskId: 'task-a',
          skippedAt: '2026-12-25T05:00:00.000Z',
        }),
      ],
    });
    await harness.dayPlans.save({
      date: today,
      entries: [entry({ id: 'e-pending', date: today, source: 'routine', taskId: 'task-a' })],
    });

    const report = await harness.stats.routineCheckins(today, 7);

    expect(report.windowDays).toBe(7);
    expect(report.from).toBe('2026-12-20');
    expect(report.summaries[0]).toMatchObject({
      taskId: 'task-a',
      dueDays: 3,
      completedDays: 1,
      missedDays: 2,
      completionRate: 33,
      todayStatus: 'pending',
    });
    expect(report.details.map((item) => item.status)).toEqual(['pending', 'skipped', 'completed']);
  });

  it('只调用 listRange 与 listByIds，不调用任何写入方法', async () => {
    const harness = createHarness();
    await harness.tasks.insert(routineTask({ id: 'task-a' }));
    await harness.dayPlans.save({
      date: today,
      entries: [entry({ id: 'e-1', date: today, source: 'routine', taskId: 'task-a' })],
    });
    const listRange = vi.spyOn(harness.dayPlans, 'listRange');
    const listByIds = vi.spyOn(harness.tasks, 'listByIds');
    const dayPlanWrites = [
      vi.spyOn(harness.dayPlans, 'save'),
      vi.spyOn(harness.dayPlans, 'get'),
    ];
    const taskWrites = [
      vi.spyOn(harness.tasks, 'insert'),
      vi.spyOn(harness.tasks, 'update'),
      vi.spyOn(harness.tasks, 'remove'),
      vi.spyOn(harness.tasks, 'list'),
      vi.spyOn(harness.tasks, 'get'),
    ];

    await harness.stats.routineCheckins(today, 7);

    expect(listRange).toHaveBeenCalledTimes(1);
    expect(listByIds).toHaveBeenCalledTimes(1);
    for (const spy of [...dayPlanWrites, ...taskWrites]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('窗口无 routine 条目时不发起任务查询，返回空报告', async () => {
    const harness = createHarness();
    await harness.dayPlans.save({
      date: today,
      entries: [entry({ id: 'e-draw', date: today, source: 'draw', taskId: 'task-a' })],
    });
    const listByIds = vi.spyOn(harness.tasks, 'listByIds');
    const listRange = vi.spyOn(harness.dayPlans, 'listRange');

    const report = await harness.stats.routineCheckins(today, 30);

    expect(listRange).toHaveBeenCalledTimes(1);
    expect(listByIds).not.toHaveBeenCalled();
    expect(report).toEqual({
      today,
      from: '2026-11-27',
      to: today,
      windowDays: 30,
      summaries: [],
      details: [],
    });
  });

  it('入参非法时在读取仓储前抛 ZodError', async () => {
    const harness = createHarness();
    const listRange = vi.spyOn(harness.dayPlans, 'listRange');

    await expect(harness.stats.routineCheckins(today, 14 as 7 | 30)).rejects.toBeInstanceOf(ZodError);
    await expect(harness.stats.routineCheckins('2026-02-30', 7)).rejects.toBeInstanceOf(ZodError);
    expect(listRange).not.toHaveBeenCalled();
  });

  it('撤销联动：未收官清 completedAt 后今天转今日待打卡，汇总重算', async () => {
    const harness = createHarness();
    await harness.tasks.insert(routineTask({ id: 'task-a', title: '固定项 A' }));
    const todayEntry = entry({
      id: 'e-today',
      date: today,
      source: 'routine',
      taskId: 'task-a',
      completedAt: '2026-12-26T00:15:00.000Z',
    });
    await harness.dayPlans.save({
      date: '2026-12-24',
      entries: [
        entry({
          id: 'e-hist-done',
          date: '2026-12-24',
          source: 'routine',
          taskId: 'task-a',
          completedAt: '2026-12-24T00:15:00.000Z',
        }),
      ],
    });
    await harness.dayPlans.save({
      date: '2026-12-25',
      entries: [entry({ id: 'e-hist-missed', date: '2026-12-25', source: 'routine', taskId: 'task-a' })],
    });
    await harness.dayPlans.save({ date: today, entries: [todayEntry] });

    const before = await harness.stats.routineCheckins(today, 7);
    expect(before.summaries[0]).toMatchObject({
      dueDays: 3,
      completedDays: 2,
      missedDays: 1,
      completionRate: 67,
      todayStatus: 'completed',
    });

    await harness.dayPlans.save({
      date: today,
      entries: [{ ...todayEntry, completedAt: null }],
    });
    const after = await harness.stats.routineCheckins(today, 7);

    expect(after.summaries[0]).toMatchObject({
      dueDays: 3,
      completedDays: 1,
      missedDays: 2,
      completionRate: 33,
      todayStatus: 'pending',
    });
    expect(after.details.find((item) => item.date === today)).toMatchObject({
      status: 'pending',
      completedAt: null,
    });
    expect(after.details.find((item) => item.date === '2026-12-24')?.status).toBe('completed');
    expect(after.details.find((item) => item.date === '2026-12-25')?.status).toBe('missed');
  });

  it('撤销联动：今天已收官条目清 completedAt 后判未打卡，不判今日待打卡', async () => {
    const harness = createHarness();
    await harness.tasks.insert(routineTask({ id: 'task-a', title: '固定项 A' }));
    const todayEntry = entry({
      id: 'e-today',
      date: today,
      source: 'routine',
      taskId: 'task-a',
      completedAt: '2026-12-26T00:15:00.000Z',
      closedAt: '2026-12-26T12:00:00.000Z',
    });
    await harness.dayPlans.save({ date: today, entries: [todayEntry] });

    await harness.dayPlans.save({
      date: today,
      entries: [{ ...todayEntry, completedAt: null }],
    });
    const after = await harness.stats.routineCheckins(today, 7);

    expect(after.summaries[0]).toMatchObject({
      dueDays: 1,
      completedDays: 0,
      missedDays: 1,
      completionRate: 0,
      todayStatus: 'missed',
    });
    expect(after.details[0]).toMatchObject({ status: 'missed', completedAt: null });
  });
});
