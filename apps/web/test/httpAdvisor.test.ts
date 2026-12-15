import { describe, expect, it } from 'vitest';
import { HttpAdvisor } from '../src/data/httpAdvisor';
import {
  defaultDayContext,
  settingsSchema,
  type DayPlanRepository,
  type Task,
  type TaskRepository,
} from '@elastic-reminder/domain';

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
    cycleWeekday: null,
    estimatedMinutes: 60,
    fixedTime: null,
    order: 0,
    lastTouchedAt: '2026-12-11T00:00:00.000Z',
    lastRejectedAt: null,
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

  it('把今天被换掉过的候选标成负反馈（FR-70）', async () => {
    const calls: { init: RequestInit }[] = [];
    const advisor = new HttpAdvisor({
      fetchImpl: async (_url, init) => {
        calls.push({ init: init ?? {} });
        return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
      },
    });
    const rejected = makeTask({ id: 'b', title: '回邮件', lastRejectedAt: '2026-12-11T02:00:00.000Z' });
    const older = makeTask({ id: 'c', title: '写周报', lastRejectedAt: '2026-12-09T02:00:00.000Z' });

    await advisor.recommendDraw({ ...INPUT, candidates: [rejected, older] });

    const body = JSON.parse(String(calls[0]?.init.body)) as {
      candidates: { id: string; rejectedToday: boolean }[];
    };
    expect(body.candidates).toEqual([
      expect.objectContaining({ id: 'b', rejectedToday: true }),
      expect.objectContaining({ id: 'c', rejectedToday: false }),
    ]);
  });

  it('服务端返回非 2xx 时抛错', async () => {
    const advisor = new HttpAdvisor({
      fetchImpl: async () => new Response(JSON.stringify({ error: '未配置 AI 服务' }), { status: 503 }),
    });

    await expect(advisor.recommendDraw(INPUT)).rejects.toThrow('未配置 AI 服务');
  });

  it('带上近期完成情况', async () => {
    const calls: { init: RequestInit }[] = [];
    const advisor = new HttpAdvisor({
      fetchImpl: async (_url, init) => {
        calls.push({ init: init ?? {} });
        return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
      },
      dayPlans: {
        listRange: async () => [
          {
            date: '2026-12-10',
            entries: [
              {
                id: 'e1',
                date: '2026-12-10',
                taskId: 'a',
                source: 'draw',
                order: 0,
                recommendedSlot: null,
                slotIgnored: false,
                aiReason: '',
                completedAt: '2026-12-10T12:00:00.000Z',
                skippedAt: null,
                closedAt: null,
                createdAt: '2026-12-10T09:00:00.000Z',
              },
            ],
          },
        ],
      } as unknown as DayPlanRepository,
      tasks: { list: async () => [makeTask({ id: 'a', title: '写周报', weight: 'heavy' })] } as unknown as TaskRepository,
    });


    await advisor.recommendDraw(INPUT);

    const body = JSON.parse(String(calls[0]?.init.body)) as {
      history: { from: string; to: string; drawnCount: number; completedCount: number; byWeight: { heavy: unknown } };
      rhythm: unknown[];
    };
    expect(body.history).toMatchObject({ from: '2026-12-05', to: '2026-12-11', drawnCount: 1, completedCount: 1 });
    expect(body.history.byWeight.heavy).toEqual({ drawn: 1, completed: 1 });
    expect(body.rhythm).toEqual([]);
  });

  it('错误响应不是 JSON 时退回状态码', async () => {
    const advisor = new HttpAdvisor({
      fetchImpl: async () => new Response('boom', { status: 500 }),
    });

    await expect(advisor.recommendDraw(INPUT)).rejects.toThrow(/500/);
  });

  it('走同源 /api/advisor/draw，不带 key 也不带 token', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const advisor = new HttpAdvisor({
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
        return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
      },
    });

    await advisor.recommendDraw(INPUT);

    expect(calls[0]?.url).toBe('/api/advisor/draw');
    expect(calls[0]?.headers.authorization).toBeUndefined();
    expect(calls[0]?.headers['x-deepseek-key']).toBeUndefined();
  });

  it('上游 502 时重试一次就成功', async () => {
    let count = 0;
    const advisor = new HttpAdvisor({
      retryDelayMs: 0,
      fetchImpl: async () => {
        count += 1;
        if (count === 1) {
          return new Response(JSON.stringify({ error: 'AI 服务调用失败：timeout' }), { status: 502 });
        }
        return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
      },
    });

    await expect(advisor.recommendDraw(INPUT)).resolves.toEqual([]);
    expect(count).toBe(2);
  });

  it('两次都 502 时把服务端原因抛出来', async () => {
    let count = 0;
    const advisor = new HttpAdvisor({
      retryDelayMs: 0,
      fetchImpl: async () => {
        count += 1;
        return new Response(JSON.stringify({ error: 'AI 服务调用失败：timeout' }), { status: 502 });
      },
    });

    await expect(advisor.recommendDraw(INPUT)).rejects.toThrow(/timeout/);
    expect(count).toBe(2);
  });

  it('500 是业务错误，不重试', async () => {
    let count = 0;
    const advisor = new HttpAdvisor({
      retryDelayMs: 0,
      fetchImpl: async () => {
        count += 1;
        return new Response('boom', { status: 500 });
      },
    });

    await expect(advisor.recommendDraw(INPUT)).rejects.toThrow();
    expect(count).toBe(1);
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
  });
});

describe('HttpAdvisor.ping', () => {
  it('服务端接受连接时返回 ok', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const advisor = new HttpAdvisor({
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(JSON.stringify({ intents: [] }), { status: 200 });
      },
    });

    expect(await advisor.ping()).toBe(true);
    expect(calls[0]?.url).toBe('/api/advisor/parse');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: '连接测试', tasks: [] });
  });

  it('失败时抛错并带上服务端原因', async () => {
    const advisor = new HttpAdvisor({
      retryDelayMs: 0,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'AI 服务调用失败：api key is invalid' }), { status: 502 }),
    });

    await expect(advisor.ping()).rejects.toThrow('api key is invalid');
  });
});

describe('HttpAdvisor.parseInstruction', () => {
  it('把指令与库里任务发给服务端并解析意图', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const advisor = new HttpAdvisor({
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(
          JSON.stringify({
            intents: [{ action: 'delete', taskId: 'a', title: '读厚书', requiresConfirmation: true }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });

    const intents = await advisor.parseInstruction({
      text: '把那本厚书从库里删了',
      tasks: [makeTask({ id: 'a', title: '读厚书' })],
    });

    expect(intents).toEqual([{ action: 'delete', taskId: 'a', title: '读厚书', requiresConfirmation: true }]);
    expect(calls[0]?.url).toBe('/api/advisor/parse');
    const body = JSON.parse(String(calls[0]?.init.body)) as {
      text: string;
      tasks: { id: string; title: string; kind: string; status: string }[];
    };
    expect(body.text).toBe('把那本厚书从库里删了');
    expect(body.tasks[0]).toMatchObject({ id: 'a', title: '读厚书', kind: 'flexible', status: 'pool' });
  });

  it('服务端返回非 2xx 时抛错', async () => {
    const advisor = new HttpAdvisor({
      fetchImpl: async () => new Response(JSON.stringify({ error: '未配置 AI 服务' }), { status: 503 }),
    });

    await expect(advisor.parseInstruction({ text: '加个任务', tasks: [] })).rejects.toThrow('未配置 AI 服务');
  });
});

describe('HttpAdvisor 节奏提醒', () => {
  it('本地历史里有稳定完不成的时段时带上提醒', async () => {
    const calls: { init: RequestInit }[] = [];
    const plans = ['2026-11-25', '2026-12-02', '2026-12-09'].map((date, index) => ({
      date,
      entries: [
        {
          id: `e-${index}`,
          date,
          taskId: 'a',
          source: 'draw',
          order: 0,
          recommendedSlot: { start: '15:00', end: '16:00' },
          slotIgnored: false,
          aiReason: '',
          completedAt: null,
          skippedAt: null,
          closedAt: null,
          createdAt: `${date}T09:00:00.000Z`,
        },
      ],
    }));
    const advisor = new HttpAdvisor({
      fetchImpl: async (_url, init) => {
        calls.push({ init: init ?? {} });
        return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
      },
      dayPlans: { listRange: async () => plans } as unknown as DayPlanRepository,
      tasks: { list: async () => [makeTask({ id: 'a', title: '锻炼', tags: ['personal'] })] } as unknown as TaskRepository,
    });

    await advisor.recommendDraw(INPUT);

    const body = JSON.parse(String(calls[0]?.init.body)) as {
      rhythm: { weekdayLabel: string; periodLabel: string; tagLabel: string; drawn: number }[];
    };
    expect(body.rhythm).toHaveLength(1);
    expect(body.rhythm[0]).toMatchObject({ weekdayLabel: '周三', periodLabel: '下午', tagLabel: '个人', drawn: 3 });
  });
});
