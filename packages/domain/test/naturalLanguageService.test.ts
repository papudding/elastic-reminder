import { describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, NotImplementedError, NaturalLanguageService } from '../src/index.js';
import type { TaskIntent } from '../src/index.js';
import { FakeAdvisor } from './fakes.js';
import { createHarness } from './harness.js';

function create(title: string, overrides: Partial<TaskIntent> = {}): TaskIntent {
  return { action: 'create', taskId: null, title, requiresConfirmation: false, ...overrides };
}

function service(): NaturalLanguageService {
  return new NaturalLanguageService({ taskPool: createHarness().taskPool });
}

describe('NaturalLanguageService.interpret', () => {
  it('把库里任务连同指令交给顾问解析', async () => {
    const harness = createHarness();
    const advisor = new FakeAdvisor();
    const task = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    advisor.intents = [{ action: 'delete', taskId: task.id, title: '读厚书', requiresConfirmation: true }];
    const naturalLanguage = new NaturalLanguageService({ taskPool: harness.taskPool, advisor });

    const result = await naturalLanguage.interpret('把那本厚书从库里删了');

    expect(result).toHaveLength(1);
    expect(advisor.parseCalls[0]?.text).toBe('把那本厚书从库里删了');
    expect(advisor.parseCalls[0]?.tasks.map((item) => item.id)).toContain(task.id);
  });

  it('没配顾问时抛未实现', async () => {
    await expect(service().interpret('加个任务')).rejects.toBeInstanceOf(NotImplementedError);
  });
});

describe('NaturalLanguageService.apply', () => {
  it('新增任务落库并带上属性', async () => {
    const harness = createHarness();
    const naturalLanguage = new NaturalLanguageService({ taskPool: harness.taskPool });

    await naturalLanguage.apply([create('下班跑步', { weight: 'light', tags: ['personal'] })], false);

    const created = (await harness.taskPool.listPool()).find((task) => task.title === '下班跑步');
    expect(created?.weight).toBe('light');
    expect(created?.tags).toEqual(['personal']);
    expect(created?.kind).toBe('flexible');
  });

  it('新增固定项要带周期', async () => {
    await expect(service().apply([create('背单词', { kind: 'routine' })], false)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('新增固定项带周期时落库', async () => {
    const harness = createHarness();
    const naturalLanguage = new NaturalLanguageService({ taskPool: harness.taskPool });

    await naturalLanguage.apply([create('背单词', { kind: 'routine', cycle: 'weekday' })], false);

    const created = (await harness.taskPool.listPool()).find((task) => task.title === '背单词');
    expect(created?.kind).toBe('routine');
    expect(created?.cycle).toBe('weekday');

    await naturalLanguage.apply(
      [create('下班跑步', { kind: 'routine', cycle: 'weekly', cycleWeekday: 3 })],
      false,
    );
    const weekly = (await harness.taskPool.listPool()).find((task) => task.title === '下班跑步');
    expect(weekly?.cycle).toBe('weekly');
    expect(weekly?.cycleWeekday).toBe(3);
  });

  it('新增缺标题时抛冲突', async () => {
    await expect(service().apply([create('', { title: null })], false)).rejects.toBeInstanceOf(ConflictError);
  });

  it('修改任务标题并返回受影响的任务', async () => {
    const harness = createHarness();
    const naturalLanguage = new NaturalLanguageService({ taskPool: harness.taskPool });
    const task = await harness.taskPool.createTask({ title: '旧标题', kind: 'flexible' });

    const affected = await naturalLanguage.apply(
      [{ action: 'update', taskId: task.id, title: '新标题', requiresConfirmation: false }],
      false,
    );

    expect((await harness.taskPool.getTask(task.id)).title).toBe('新标题');
    expect(affected.map((item) => item.title)).toEqual(['新标题']);
  });

  it('删除未确认时抛冲突且任务还在', async () => {
    const harness = createHarness();
    const naturalLanguage = new NaturalLanguageService({ taskPool: harness.taskPool });
    const task = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });

    await expect(
      naturalLanguage.apply(
        [{ action: 'delete', taskId: task.id, title: '读厚书', requiresConfirmation: true }],
        false,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await harness.taskPool.listPool()).toHaveLength(1);
  });

  it('删除确认后任务被删', async () => {
    const harness = createHarness();
    const naturalLanguage = new NaturalLanguageService({ taskPool: harness.taskPool });
    const task = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });

    const affected = await naturalLanguage.apply(
      [{ action: 'delete', taskId: task.id, title: '读厚书', requiresConfirmation: true }],
      true,
    );

    expect(await harness.taskPool.listPool()).toHaveLength(0);
    expect(affected.map((item) => item.title)).toEqual(['读厚书']);
  });

  it('操作库里没有的任务抛未找到', async () => {
    await expect(
      service().apply([{ action: 'update', taskId: 'ghost', title: '改标题', requiresConfirmation: false }], false),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('修改与删除缺 taskId 时抛冲突', async () => {
    await expect(
      service().apply([{ action: 'update', taskId: null, title: '改标题', requiresConfirmation: false }], false),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('删除意图必须标记需要确认', async () => {
    const harness = createHarness();
    const naturalLanguage = new NaturalLanguageService({ taskPool: harness.taskPool });
    const task = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });

    await expect(
      naturalLanguage.apply(
        [{ action: 'delete', taskId: task.id, title: '读厚书', requiresConfirmation: false }],
        true,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
