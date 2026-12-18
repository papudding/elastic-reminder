import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChatActions } from '../src/chat/actions.js';
import { createContainer, type ServerContainer } from '../src/container.js';
import { TEST_DATE, useFixedDate, useRealDate } from './fixedTime.js';

/**
 * 覆盖度检查：每个聊天动作都要能被调通。
 * 这里只验「动作层」，不验模型是否会正确选工具（那部分在 chatRoute 里用假模型测）。
 */

let container: ServerContainer;
let actions: ReturnType<typeof createChatActions>;

beforeEach(() => {
  useFixedDate();
  container = createContainer(':memory:');
  actions = createChatActions(container);
});

afterEach(() => {
  useRealDate();
});

async function add(title: string): Promise<string> {
  const result = await actions.task_add.execute({ title });
  return (result.data as { id: string }).id;
}

async function draw(): Promise<void> {
  await actions.day_draw.execute({});
}

describe('聊天动作覆盖度', () => {
  it('today_list / pool_list 能读', async () => {
    await add('读列表');
    expect((await actions.pool_list.execute({ limit: 10 })).summary).toContain('1');
    expect((await actions.today_list.execute({})).summary).toContain('今天有');
  });

  it('task_add / task_update 能写', async () => {
    const id = await add('写周报');
    const updated = await actions.task_update.execute({
      taskId: id,
      title: '写月报',
      weight: 'heavy',
      tags: ['工作'],
      estimatedMinutes: 45,
    });
    expect(updated.summary).toContain('写月报');
    const task = await container.services.taskPool.getTask(id);
    expect(task.estimatedMinutes).toBe(45);
    expect(task.weight).toBe('heavy');
  });

  it('task_progress 支持增量', async () => {
    const id = await add('推进度');
    await actions.task_progress.execute({ taskId: id, delta: 30 });
    expect((await container.services.taskPool.getTask(id)).progress).toBe(30);
  });

  it('day_draw / task_complete / task_return_to_pool / task_swap / task_slot', async () => {
    await add('A 任务');
    await add('B 任务');
    await draw();

    const date = new Date().toLocaleDateString('en-CA');
    const drawn = await container.services.today.getToday(date);
    expect(drawn.length).toBeGreaterThan(0);
    const first = drawn[0]!.task.id;

    const slot = await actions.task_slot.execute({ taskId: first, start: '08:00', end: '08:30' });
    expect(slot.summary).toContain('08:00');

    // 换一条：库里补一条候选
    await add('备选任务');
    const swapped = await actions.task_swap.execute({ taskId: first });
    expect(swapped.summary).toContain('换');

    // 放回库里：换过之后 first 已经不在清单里，重新取一条
    const afterSwap = await container.services.today.getToday(date);
    const back = await actions.task_return_to_pool.execute({ taskId: afterSwap[0]!.task.id });
    expect(back.summary).toContain('放回');

    // 再抽一次，完成其中一条
    await draw();
    const again = await container.services.today.getToday(date);
    expect(again.length).toBeGreaterThan(0);
    const done = await actions.task_complete.execute({ taskId: again[0]!.task.id });
    expect(done.summary).toContain('完成');
  });

  it('routine_create / routine_skip_today / routine_demote', async () => {
    const created = await actions.routine_create.execute({ title: '每天喝水', fixedTime: '08:00' });
    const id = (created.data as { id: string }).id;
    const skip = await actions.routine_skip_today.execute({ taskId: id });
    expect(skip.summary).toContain('跳过');
    const demote = await actions.routine_demote.execute({ taskId: id });
    expect(demote.summary).toContain('弹性任务');
  });

  it('day_context_set 能加忙碌时段', async () => {
    const result = await actions.day_context_set.execute({ busyStart: '15:00', busyEnd: '16:00', busyLabel: '评审' });
    expect(result.summary).toContain('15:00');
    const date = new Date().toLocaleDateString('en-CA');
    const context = await container.services.dayContext.getContext(date);
    expect(context.busyBlocks.some((block) => block.label === '评审')).toBe(true);
  });

  it('day_context_set 能给别的日子加日程段', async () => {
    const result = await actions.day_context_set.execute({
      date: '2026-12-20',
      busyStart: '10:00',
      busyEnd: '10:45',
      busyLabel: '德语1v1',
    });
    expect(result.summary).toContain('2026-12-20');
    const context = await container.services.dayContext.getContext('2026-12-20');
    expect(context.busyBlocks).toHaveLength(1);
    expect(context.busyBlocks[0]).toMatchObject({ start: '10:00', end: '10:45', label: '德语1v1' });
    // 不传 date 的老用法仍然只动今天，不能被带脏。
    expect((await container.services.dayContext.getContext(TEST_DATE)).busyBlocks).toHaveLength(0);
  });

  it('pool_archive / pool_restore', async () => {
    const id = await add('归档我');
    expect((await actions.pool_archive.execute({ taskId: id })).summary).toContain('归档');
    expect((await container.services.taskPool.getTask(id)).status).toBe('archived');
    expect((await actions.pool_restore.execute({ taskId: id })).summary).toContain('放回');
    expect((await container.services.taskPool.getTask(id)).status).toBe('pool');
  });

  it('routine_update 能改周期、固定时间、分类', async () => {
    const created = await actions.routine_create.execute({ title: '每天喝水' });
    const id = (created.data as { id: string }).id;
    const result = await actions.routine_update.execute({
      taskId: id,
      cycle: 'weekday',
      fixedTime: '08:30',
      category: '健康',
    });
    expect(result.summary).toContain('周期改成 weekday');
    const task = await container.services.taskPool.getTask(id);
    expect(task.cycle).toBe('weekday');
    expect(task.fixedTime).toBe('08:30');
    expect(task.category).toBe('健康');
  });

  it('schedule_list / update / delete 走二次确认', async () => {
    await actions.day_context_set.execute({ busyStart: '15:00', busyEnd: '16:00', busyLabel: '评审' });
    const listed = await actions.schedule_list.execute({});
    const blocks = listed.data as { id: string; label: string }[];
    const firstBlock = blocks[0]!;
    expect(blocks.length).toBe(1);

    const updated = await actions.schedule_update.execute({ blockId: firstBlock.id, start: '15:30', end: '16:30' });
    expect(updated.summary).toContain('15:30');

    await expect(actions.schedule_delete.execute({ blockId: firstBlock.id })).rejects.toThrow('先确认');
    const deleted = await actions.schedule_delete.execute({ blockId: firstBlock.id, confirm: true });
    expect(deleted.summary).toContain('删掉');
  });

  it('task_update 能写备注、链接、约期', async () => {
    const id = await add('送礼');
    await actions.task_update.execute({
      taskId: id,
      note: '买两瓶酒',
      url: 'https://example.com/gift',
      dueDate: '2027-01-12',
      dueTime: '11:00',
    });
    const task = await container.services.taskPool.getTask(id);
    expect(task.note).toBe('买两瓶酒');
    expect(task.url).toBe('https://example.com/gift');
    expect(task.dueDate).toBe('2027-01-12');
    expect(task.dueTime).toBe('11:00');
  });

  it('task_delete 要二次确认，确认后连同子任务一起删', async () => {
    const id = await add('要删的父任务');
    await actions.subtask_add.execute({ parentId: id, title: '子任务 A' });
    await expect(actions.task_delete.execute({ taskId: id })).rejects.toThrow('先确认');
    const result = await actions.task_delete.execute({ taskId: id, confirm: true });
    expect(result.summary).toContain('子任务');
    await expect(container.services.taskPool.getTask(id)).rejects.toThrow();
  });

  it('subtask_add / subtask_toggle 能加能勾', async () => {
    const id = await add('父任务');
    const added = await actions.subtask_add.execute({ parentId: id, title: '第一步' });
    const childId = (added.data as { id: string }).id;
    await actions.subtask_toggle.execute({ taskId: childId, done: true });
    const child = await container.services.taskPool.getTask(childId);
    expect(child.progress).toBe(100);
  });

  it('settings_get / settings_update 能读写', async () => {
    const before = await actions.settings_get.execute({});
    expect(before.summary).toContain('每天抽');
    await actions.settings_update.execute({ drawCountMin: 1, drawCountMax: 2, workdayWorkPercent: 60 });
    const after = await container.services.settings.getSettings();
    expect(after.drawCountMin).toBe(1);
    expect(after.drawCountMax).toBe(2);
    expect(after.workdayTagRatio.work).toBeCloseTo(0.6, 5);
  });

  it('task_split 一次拆成多条子任务', async () => {
    const id = await add('读书');
    const result = await actions.task_split.execute({ taskId: id, titles: ['第一章', '第二章', '第三章'] });
    expect(result.summary).toContain('3 步');
    const all = await container.services.taskPool.listPool();
    expect(all.filter((task) => task.parentId === id)).toHaveLength(3);
  });

  it('day_close 要确认，确认后未完成的回库', async () => {
    await add('没做完的事');
    await actions.day_draw.execute({});
    await expect(actions.day_close.execute({})).rejects.toThrow('确认');
    const closed = await actions.day_close.execute({ confirm: true });
    expect(closed.summary).toContain('收工');
    expect(await container.services.today.getToday(new Date().toLocaleDateString('en-CA'))).toHaveLength(0);
  });

  it('checkin_undo 撤掉今天的打卡', async () => {
    const created = await actions.routine_create.execute({ title: '喝水' });
    const id = (created.data as { id: string }).id;
    await actions.task_complete.execute({ taskId: id });
    const checked = await container.services.today.completedRoutines(new Date().toLocaleDateString('en-CA'));
    expect(checked).toHaveLength(1);
    const undone = await actions.checkin_undo.execute({ title: '喝水' });
    expect(undone.summary).toContain('已撤销');
    expect(await container.services.today.completedRoutines(new Date().toLocaleDateString('en-CA'))).toHaveLength(0);
  });

  it('logs_view 在没有 docker socket 时给出明确报错', async () => {
    await expect(actions.logs_view.execute({ lines: 20 })).rejects.toThrow('docker socket');
  });

  it('stats_week 能读', async () => {
    expect((await actions.stats_week.execute({ weeks: 1 })).summary).toContain('周');
  });
});
