import { beforeEach, describe, expect, it } from 'vitest';
import { createChatActions } from '../src/chat/actions.js';
import { createContainer, type ServerContainer } from '../src/container.js';

function localDate(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const TODAY = localDate(new Date());

let container: ServerContainer;
let actions: ReturnType<typeof createChatActions>;

beforeEach(() => {
  container = createContainer(':memory:');
  actions = createChatActions(container);
});

async function add(title: string): Promise<{ id: string; title: string }> {
  const result = await actions.task_add.execute({ title });
  const task = result.data as { id: string; title: string };
  return task;
}

async function drawOne(): Promise<void> {
  await actions.day_draw.execute({});
}

describe('聊天动作', () => {
  it('加任务后能在库里查到', async () => {
    const task = await add('写周报');
    const pool = await actions.pool_list.execute({ limit: 20 });
    const ids = (pool.data as { id: string }[]).map((item) => item.id);
    expect(ids).toContain(task.id);
    expect(pool.summary).toContain('1');
  });

  it('抽一条后今日清单里能看到它，进度能按增量改', async () => {
    const task = await add('读论文');
    await drawOne();
    const today = await actions.today_list.execute({});
    const items = today.data as { id: string; title: string }[];
    expect(items.map((item) => item.id)).toContain(task.id);

    const progress = await actions.task_progress.execute({ taskId: task.id, delta: 30 });
    expect(progress.summary).toContain('30%');
    const after = await actions.today_list.execute({});
    expect((after.data as { progress: number }[])[0]?.progress).toBe(30);
  });

  it('完成今日任务后条目记完成', async () => {
    const task = await add('回邮件');
    await drawOne();
    await actions.task_complete.execute({ taskId: task.id });
    const items = await container.services.today.getToday(TODAY);
    expect(items.find((item) => item.task.id === task.id)?.entry.completedAt).not.toBeNull();
    const stored = await container.services.taskPool.getTask(task.id);
    expect(stored.progress).toBe(100);
  });

  it('不在今日清单里的任务，完成会给出人话提示', async () => {
    const task = await add('还没抽进来');
    await expect(actions.task_complete.execute({ taskId: task.id })).rejects.toThrow('不在今天的清单里');
  });

  it('放回库里后任务回到任务池', async () => {
    const task = await add('被放回的任务');
    await drawOne();
    await actions.task_return_to_pool.execute({ taskId: task.id });
    const pool = await actions.pool_list.execute({ limit: 20 });
    expect((pool.data as { id: string }[]).map((item) => item.id)).toContain(task.id);
  });

  it('建固定项后今日清单里带固定时间', async () => {
    await actions.routine_create.execute({ title: '喝水', cycle: 'daily', cycleWeekday: null, fixedTime: '09:00' });
    await drawOne();
    const today = await actions.today_list.execute({});
    const items = today.data as { title: string; slot: { start: string } | null }[];
    expect(items.find((item) => item.title === '喝水')?.slot?.start).toBe('09:00');
  });

  it('改动过的参数不会写到库里（参数校验）', async () => {
    await expect(actions.task_slot.execute({ taskId: 'nope', start: '25:00', end: '26:00' })).rejects.toThrow();
  });

  it('库里没有可抽的任务时，抽一条给出人话结果', async () => {
    const result = await actions.day_draw.execute({});
    expect(result.summary).toContain('没有可抽');
  });

  it('今日列表摘要带条数', async () => {
    await add('任务一');
    await add('任务二');
    await drawOne();
    const today = await actions.today_list.execute({});
    expect(today.summary).toBe('今天有 2 条');
  });

  it('今天是当前日期', async () => {
    expect(TODAY).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
