import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildParsePrompt, toTaskIntents } from '../src/ai/suggestionMap.js';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const TASKS = [
  { id: 'a', title: '读厚书', kind: 'flexible', status: 'pool' },
  { id: 'b', title: '写周报', kind: 'flexible', status: 'today' },
];

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp(createContainer(':memory:'));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function post(body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/advisor/parse`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/advisor/parse', () => {
  it('参数不合法返回 400', async () => {
    expect((await post({ text: '', tasks: TASKS })).status).toBe(400);
    expect((await post({ text: '加个任务' })).status).toBe(400);
    expect((await post({ text: 'x'.repeat(501), tasks: TASKS })).status).toBe(400);
  });

  it.skipIf(process.env.DEEPSEEK_API_KEY !== undefined)('未配置 key 时返回 503', async () => {
    const response = await post({ text: '把那本厚书从库里删了', tasks: TASKS });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: expect.any(String) });
  });
});

describe('toTaskIntents（FR-75 落库前校验）', () => {
  const ids = TASKS.map((task) => task.id);

  it('丢掉库里没有的 taskId', () => {
    const result = toTaskIntents(
      [
        { action: 'delete', taskId: 'ghost', title: '不存在' },
        { action: 'delete', taskId: 'a', title: '读厚书' },
      ],
      ids,
    );

    expect(result.map((item) => item.taskId)).toEqual(['a']);
  });

  it('删除意图一律要求确认', () => {
    const result = toTaskIntents([{ action: 'delete', taskId: 'a', title: '读厚书', requiresConfirmation: false }], ids);

    expect(result[0]?.requiresConfirmation).toBe(true);
  });

  it('新增意图清掉 taskId，缺标题的丢弃', () => {
    const result = toTaskIntents(
      [
        { action: 'create', taskId: 'a', title: '下班跑步' },
        { action: 'create', title: '' },
      ],
      ids,
    );

    expect(result).toHaveLength(1);
    expect(result[0]?.taskId).toBeNull();
    expect(result[0]?.title).toBe('下班跑步');
  });

  it('修改意图缺 taskId 的丢弃', () => {
    expect(toTaskIntents([{ action: 'update', title: '改标题' }], ids)).toEqual([]);
  });

  it('非法枚举值归一为缺省', () => {
    const result = toTaskIntents(
      [{ action: 'create', title: '下班跑步', kind: 'weird', weight: 'huge', cycle: 'wednesday', tags: 'work' }],
      ids,
    );

    expect(result[0]?.kind).toBeUndefined();
    expect(result[0]?.weight).toBeUndefined();
    expect(result[0]?.cycle).toBeUndefined();
    expect(result[0]?.tags).toBeUndefined();
  });

  it('合法属性原样保留', () => {
    const result = toTaskIntents(
      [
        {
          action: 'create',
          title: '下班跑步',
          kind: 'routine',
          cycle: 'weekday',
          weight: 'light',
          tags: ['personal'],
          estimatedMinutes: 30,
        },
      ],
      ids,
    );

    expect(result[0]).toMatchObject({
      kind: 'routine',
      cycle: 'weekday',
      weight: 'light',
      tags: ['personal'],
      estimatedMinutes: 30,
    });
  });

  it('自由标签（中文 / # 写法）原样保留', () => {
    const result = toTaskIntents(
      [{ action: 'create', title: '下班跑步', tags: ['健康', '#运动'] }],
      ids,
    );

    expect(result[0]?.tags).toEqual(['健康', '#运动']);
  });

  it('解析提示词要求用户提到标签时填 tags', () => {
    const prompt = buildParsePrompt({ text: '加一条跑步 #健康', tasks: [] });

    expect(prompt).toContain('必须按原话填进 tags');
    expect(prompt).toContain('用户没提标签就不填');
  });

  it('每周意图保留周几（FR-75）', () => {
    const result = toTaskIntents(
      [{ action: 'create', title: '下班跑步', kind: 'routine', cycle: 'weekly', cycleWeekday: 3 }],
      ids,
    );

    expect(result[0]).toMatchObject({ cycle: 'weekly', cycleWeekday: 3 });
  });

  it('周几越界或没有 weekly 时丢掉（FR-75）', () => {
    const result = toTaskIntents(
      [
        { action: 'create', title: '下班跑步', kind: 'routine', cycle: 'weekly', cycleWeekday: 9 },
        { action: 'create', title: '背单词', kind: 'routine', cycle: 'daily', cycleWeekday: 3 },
      ],
      ids,
    );

    expect(result[0]?.cycleWeekday).toBeUndefined();
    expect(result[0]?.cycle).toBe('weekly');
    expect(result[1]?.cycleWeekday).toBeUndefined();
  });

  it('标题截断到 200 字', () => {
    const result = toTaskIntents([{ action: 'create', title: 'x'.repeat(300) }], ids);

    expect(result[0]?.title).toHaveLength(200);
  });
});
