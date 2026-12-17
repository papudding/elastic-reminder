import { describe, expect, it } from 'vitest';
import type { Task } from '@elastic-reminder/domain';
import { buildDrawPrompt, toDrawSuggestions } from '../src/ai/suggestionMap.js';
import { defaultDayContext } from '@elastic-reminder/domain';

const CANDIDATES = ['a', 'b', 'c'];

describe('toDrawSuggestions（FR-72 落库前校验）', () => {
  it('丢掉候选之外的任务 id', () => {
    const result = toDrawSuggestions([{ taskId: 'ghost' }, { taskId: 'a' }], CANDIDATES, 3);

    expect(result.map((item) => item.taskId)).toEqual(['a']);
  });

  it('重复 id 只保留第一次出现', () => {
    const result = toDrawSuggestions([{ taskId: 'b' }, { taskId: 'b' }, { taskId: 'a' }], CANDIDATES, 3);

    expect(result.map((item) => item.taskId)).toEqual(['b', 'a']);
  });

  it('截断到名额上限', () => {
    const result = toDrawSuggestions(
      [{ taskId: 'a' }, { taskId: 'b' }, { taskId: 'c' }],
      CANDIDATES,
      2,
    );

    expect(result.map((item) => item.taskId)).toEqual(['a', 'b']);
  });

  it('时段缺失或格式非法时归一为 null', () => {
    const result = toDrawSuggestions(
      [
        { taskId: 'a', slot: { start: '09:00', end: '10:00' } },
        { taskId: 'b', slot: { start: '9点', end: '10:00' } },
        { taskId: 'c' },
      ],
      CANDIDATES,
      3,
    );

    expect(result.map((item) => item.recommendedSlot)).toEqual([
      { start: '09:00', end: '10:00' },
      null,
      null,
    ]);
  });

  it('理由缺省为空字符串', () => {
    expect(toDrawSuggestions([{ taskId: 'a' }], CANDIDATES, 1)[0]?.reason).toBe('');
  });
});

describe('buildDrawPrompt（FR-70）', () => {
  it('提示词带上候选 id、标题与日类型', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-11',
      candidates: [
        {
          id: 'a',
          title: '写周报',
          weight: 'heavy',
          tags: ['work'],
          estimatedMinutes: 60,
          progress: 20,
        },
      ],
      context: defaultDayContext('2026-12-11'),
      count: 2,
    });

    expect(prompt).toContain('a');
    expect(prompt).toContain('写周报');
    expect(prompt).toContain('workday');
    expect(prompt).toContain('2');
  });

  it('给了排布设置时，把可排空档、午休和当前时间写进提示词', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-14',
      candidates: [
        { id: 'a', title: '写周报', weight: 'heavy', tags: ['work'], estimatedMinutes: 60, progress: 20 },
      ],
      context: defaultDayContext('2026-12-14'),
      count: 2,
      scheduling: {
        windowStartWorkday: '09:00',
        windowEndWorkday: '17:00',
        windowStartWeekend: '10:00',
        windowEndWeekend: '22:00',
        lunchStart: '12:00',
        lunchEnd: '14:00',
      },
      now: new Date('2026-12-14T08:00:00+08:00'),
    });

    expect(prompt).toContain('现在是 08:00');
    expect(prompt).toContain('当天能排的空档只有：09:00–12:00、14:00–17:00');
    expect(prompt).toContain('午休 12:00–14:00');
    expect(prompt).toContain('排布窗口 09:00–17:00');
    expect(prompt).toContain('不能早于现在');
  });

  it('今天已经过了上午时，提示词里只剩剩下的空档', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-14',
      candidates: [
        { id: 'a', title: '写周报', weight: 'heavy', tags: [], estimatedMinutes: 60, progress: 0 },
      ],
      context: defaultDayContext('2026-12-14'),
      count: 1,
      scheduling: {
        windowStartWorkday: '09:00',
        windowEndWorkday: '17:00',
        windowStartWeekend: '10:00',
        windowEndWeekend: '22:00',
        lunchStart: '12:00',
        lunchEnd: '14:00',
      },
      now: new Date('2026-12-14T15:20:00+08:00'),
    });

    expect(prompt).toContain('当天能排的空档只有：15:20–17:00');
  });
});
describe('buildDrawPrompt 带负反馈（FR-70）', () => {
  it('今天被换掉过的候选会被点名，只点这些', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-11',
      candidates: [
        { id: 'a', title: '写周报', weight: 'heavy', tags: ['work'], estimatedMinutes: 60, progress: 20 },
        {
          id: 'b',
          title: '回邮件',
          weight: 'light',
          tags: [],
          estimatedMinutes: null,
          progress: 0,
          rejectedToday: true,
        },
      ],
      context: defaultDayContext('2026-12-11'),
      count: 2,
    });

    const line = prompt.split('\n').find((row) => row.includes('别再推荐')) ?? '';
    expect(line).toContain('回邮件');
    expect(line).not.toContain('写周报');
  });

  it('没有负反馈时不出现这段提示', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-11',
      candidates: [
        { id: 'a', title: '写周报', weight: 'heavy', tags: [], estimatedMinutes: 60, progress: 20 },
      ],
      context: defaultDayContext('2026-12-11'),
      count: 1,
    });

    expect(prompt).not.toContain('别再推荐');
  });
});

describe('GET /api/advisor/status', () => {
  it('未配置 key 时报告未配置且引擎为规则', async () => {
    const { createApp } = await import('../src/app.js');
    const { createContainer } = await import('../src/container.js');
    const app = createApp(createContainer(':memory:'));
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/advisor/status`);
      expect(response.status).toBe(200);
      const status = (await response.json()) as { configured: boolean; model: string; engine: string };
      expect(status.configured).toBe(process.env.DEEPSEEK_API_KEY !== undefined);
      expect(status.model).toBe('deepseek-flash');
      expect(status.engine).toBe('rule');
    } finally {
      server.close();
    }
  });
});

describe('DeepSeekAdvisor 真实调用', () => {
  const apiKey = process.env.DEEPSEEK_API_KEY ?? '';

  it.skipIf(apiKey === '')('返回候选内的任务 id', async () => {
    const { DeepSeekAdvisor } = await import('../src/ai/deepSeekAdvisor.js');
    const { defaultDayContext, settingsSchema } = await import('@elastic-reminder/domain');
    const base = {
      parentId: null,
      note: '',
      tags: ['work'],
      progress: 0,
      status: 'pool' as const,
      cycle: null,
      cycleWeekday: null,
      estimatedMinutes: null,
      fixedTime: null,
      order: 0,
      lastTouchedAt: '2026-12-11T00:00:00.000Z',
      lastRejectedAt: null,
      createdAt: '2026-12-11T00:00:00.000Z',
      updatedAt: '2026-12-11T00:00:00.000Z',
      archivedAt: null,
    };
    const candidates: Task[] = [
      { ...base, id: 'c1', title: '写季度总结', kind: 'flexible', weight: 'heavy' },
      { ...base, id: 'c2', title: '回邮件', kind: 'flexible', weight: 'light', tags: ['work'] },
      { ...base, id: 'c3', title: '拉伸十分钟', kind: 'flexible', weight: 'light', tags: ['personal'] },
    ];
    const advisor = new DeepSeekAdvisor({ apiKey, model: process.env.DEEPSEEK_MODEL ?? 'deepseek-flash' });

    const suggestions = await advisor.recommendDraw({
      date: '2026-12-11',
      candidates,
      context: defaultDayContext('2026-12-11'),
      settings: settingsSchema.parse({ drawCountMin: 2 }),
    });

    const ids = new Set(candidates.map((candidate) => candidate.id));
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.every((item) => ids.has(item.taskId))).toBe(true);
  }, 30000);
});

describe('ai_reason 落库', () => {
  it('今日条目能往返 AI 理由', async () => {
    const { createContainer } = await import('../src/container.js');
    const { taskSchema } = await import('@elastic-reminder/domain');
    const container = createContainer(':memory:');
    const task = taskSchema.parse({
      id: 't-ai',
      parentId: null,
      title: '写周报',
      kind: 'flexible',
      status: 'pool',
      lastTouchedAt: '2026-12-11T00:00:00.000Z',
      createdAt: '2026-12-11T00:00:00.000Z',
      updatedAt: '2026-12-11T00:00:00.000Z',
    });
    await container.repositories.tasks.insert(task);

    await container.repositories.dayPlans.save({
      date: '2026-12-11',
      entries: [
        {
          id: 'e-ai',
          date: '2026-12-11',
          taskId: task.id,
          source: 'draw',
          order: 0,
          recommendedSlot: null,
          suggestedSlot: null,
          slotIgnored: false,
          aiReason: '上午精力最好',
          completedAt: null,
          skippedAt: null,
          closedAt: null,
          createdAt: '2026-12-11T00:00:00.000Z',
        },
      ],
    });

    const plan = await container.repositories.dayPlans.get('2026-12-11');
    expect(plan.entries[0]?.aiReason).toBe('上午精力最好');
    container.db.close();
  });
});

describe('DeepSeekAdvisor 失败传播', () => {
  it('服务不可达时抛错，交由 DrawService 退回规则', async () => {
    const { DeepSeekAdvisor } = await import('../src/ai/deepSeekAdvisor.js');
    const { defaultDayContext, settingsSchema } = await import('@elastic-reminder/domain');
    const advisor = new DeepSeekAdvisor({
      apiKey: 'obviously-invalid',
      model: 'deepseek-flash',
      baseURL: 'http://127.0.0.1:9/v1',
    });

    await expect(
      advisor.recommendDraw({
        date: '2026-12-11',
        candidates: [],
        context: defaultDayContext('2026-12-11'),
        settings: settingsSchema.parse({}),
      }),
    ).rejects.toThrow();
  }, 30000);
});

describe('buildDrawPrompt 带近期完成情况（FR-70）', () => {
  it('把窗口内的抽取与完成情况写进提示词', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-11',
      candidates: [
        { id: 'a', title: '写周报', weight: 'heavy', tags: ['work'], estimatedMinutes: 60, progress: 20 },
      ],
      context: defaultDayContext('2026-12-11'),
      count: 2,
      history: {
        from: '2026-12-05',
        to: '2026-12-11',
        drawnCount: 5,
        completedCount: 3,
        byWeight: {
          light: { drawn: 2, completed: 2 },
          medium: { drawn: 1, completed: 1 },
          heavy: { drawn: 2, completed: 0 },
        },
        manualTitles: ['手动放进去的'],
        carryOverTitles: ['带进度回库的'],
      },
    });

    expect(prompt).toContain('2026-12-05');
    expect(prompt).toContain('抽取 5 条');
    expect(prompt).toContain('完成 3 条');
    expect(prompt).toContain('手动放进去的');
    expect(prompt).toContain('带进度回库的');
    expect(prompt).toContain('硬骨头');
  });

  it('没有历史时不加这一段', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-11',
      candidates: [],
      context: defaultDayContext('2026-12-11'),
      count: 2,
    });

    expect(prompt).not.toContain('近期完成情况');
  });
});

describe('buildDrawPrompt 带节奏提醒（FR-71）', () => {
  it('把容易完不成的时段写进提示词', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-11',
      candidates: [],
      context: defaultDayContext('2026-12-11'),
      count: 2,
      rhythm: [
        {
          weekday: 3,
          weekdayLabel: '周三',
          period: 'afternoon',
          periodLabel: '下午',
          tag: 'personal',
          tagLabel: '个人',
          drawn: 5,
          completed: 1,
          rate: 0.2,
        },
      ],
    });

    expect(prompt).toContain('周三');
    expect(prompt).toContain('下午');
    expect(prompt).toContain('个人');
    expect(prompt).toContain('5');
    expect(prompt).toContain('避开');
  });

  it('没有节奏提醒时不加这一段', () => {
    const prompt = buildDrawPrompt({
      date: '2026-12-11',
      candidates: [],
      context: defaultDayContext('2026-12-11'),
      count: 2,
    });

    expect(prompt).not.toContain('节奏提醒');
  });
});
