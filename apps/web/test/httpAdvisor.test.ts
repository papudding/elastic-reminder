import { describe, expect, it } from 'vitest';
import { HttpAdvisor } from '../src/data/httpAdvisor';
import { defaultDayContext, settingsSchema, type Task } from '@elastic-reminder/domain';

const DATE = '2026-12-11';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'a',
    parentId: null,
    title: '写周报',
    note: '',
    kind: 'flexible',
    tags: ['work'],
    weight: 'heavy',
    progress: 0,
    status: 'pool',
    cycle: null,
    estimatedMinutes: 60,
    order: 0,
    lastTouchedAt: '2026-12-11T00:00:00.000Z',
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

const INPUT = {
  date: DATE,
  candidates: [makeTask()],
  context: defaultDayContext(DATE),
  settings: settingsSchema.parse({ drawCountMin: 2 }),
};

describe('HttpAdvisor', () => {
  it('把候选与当天上下文发给服务端并解析建议', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const advisor = new HttpAdvisor({
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(
          JSON.stringify({
            suggestions: [{ taskId: 'a', reason: '上午精力最好', recommendedSlot: { start: '09:00', end: '10:00' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });

    const suggestions = await advisor.recommendDraw(INPUT);

    expect(suggestions).toEqual([
      { taskId: 'a', reason: '上午精力最好', recommendedSlot: { start: '09:00', end: '10:00' } },
    ]);
    expect(calls[0]?.url).toBe('/api/advisor/draw');
    const body = JSON.parse(String(calls[0]?.init.body)) as {
      date: string;
      count: number;
      dayType: string;
      candidates: { id: string; title: string }[];
    };
    expect(body.date).toBe(DATE);
    expect(body.count).toBe(2);
    expect(body.dayType).toBe('workday');
    expect(body.candidates[0]).toMatchObject({ id: 'a', title: '写周报' });
  });

  it('服务端返回非 2xx 时抛错', async () => {
    const advisor = new HttpAdvisor({
      fetchImpl: async () => new Response(JSON.stringify({ error: '未配置 AI 服务' }), { status: 503 }),
    });

    await expect(advisor.recommendDraw(INPUT)).rejects.toThrow(/503/);
  });

  it('网络不可达时抛错', async () => {
    const advisor = new HttpAdvisor({
      fetchImpl: async () => {
        throw new Error('Failed to fetch');
      },
    });

    await expect(advisor.recommendDraw(INPUT)).rejects.toThrow();
  });

  it('未实现的时段排布与指令解析抛 NotImplementedError', async () => {
    const advisor = new HttpAdvisor({ fetchImpl: async () => new Response('{}') });

    await expect(advisor.scheduleSlots()).rejects.toThrow();
    await expect(advisor.parseInstruction('帮我加个任务')).rejects.toThrow();
  });
});
