import { describe, expect, it } from 'vitest';
import { AppleScriptReminderService, buildReminderScript } from '../src/reminders/appleScriptReminders.js';

interface Call {
  command: string;
  args: string[];
}

function fakeExec(calls: Call[]) {
  return async (command: string, args: string[]): Promise<{ stdout: string; stderr: string }> => {
    calls.push({ command, args });
    return { stdout: '', stderr: '' };
  };
}

describe('buildReminderScript', () => {
  it('每条任务生成一条提醒，标题里的引号与反斜杠被转义', () => {
    const script = buildReminderScript([
      { title: '写周报', slot: '09:00–10:00' },
      { title: '他说"你好"\\再聊', slot: null },
    ]);

    expect(script).toContain('tell application "Reminders"');
    expect(script).toContain('写周报（建议 09:00–10:00）');
    expect(script).toContain('他说\\"你好\\"\\\\再聊');
    expect(script).not.toContain('他说"你好"');
  });
});

describe('AppleScriptReminderService', () => {
  it('未启用时不调用 osascript', async () => {
    const calls: Call[] = [];
    const service = new AppleScriptReminderService({ enabled: false, execFile: fakeExec(calls) });

    expect(await service.push([{ title: '写周报', slot: null }])).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('非 macOS 不调用 osascript', async () => {
    const calls: Call[] = [];
    const service = new AppleScriptReminderService({
      enabled: true,
      platform: 'linux',
      execFile: fakeExec(calls),
    });

    expect(await service.push([{ title: '写周报', slot: null }])).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('没有条目时不调用', async () => {
    const calls: Call[] = [];
    const service = new AppleScriptReminderService({ enabled: true, execFile: fakeExec(calls) });

    expect(await service.push([])).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('启用且在 macOS 上时用 osascript 推提醒', async () => {
    const calls: Call[] = [];
    const service = new AppleScriptReminderService({
      enabled: true,
      platform: 'darwin',
      execFile: fakeExec(calls),
    });

    const pushed = await service.push([
      { title: '写周报', slot: '09:00–10:00' },
      { title: '回邮件', slot: null },
    ]);

    expect(pushed).toBe(2);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe('osascript');
    expect(calls[0]?.args[0]).toBe('-e');
    expect(calls[0]?.args[1]).toContain('写周报');
    expect(calls[0]?.args[1]).toContain('回邮件');
  });

  it('osascript 失败时不抛错，返回 0', async () => {
    const service = new AppleScriptReminderService({
      enabled: true,
      platform: 'darwin',
      execFile: async () => {
        throw new Error('not authorized');
      },
    });

    expect(await service.push([{ title: '写周报', slot: null }])).toBe(0);
  });
});

describe('抽取时推提醒（FR-100 联动）', () => {
  async function withServer(
    reminders: AppleScriptReminderService,
    run: (baseUrl: string) => Promise<void>,
  ): Promise<void> {
    const { createApp } = await import('../src/app.js');
    const { createContainer } = await import('../src/container.js');
    const app = createApp(createContainer(':memory:', { reminders }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address() as { port: number };
    try {
      await run(`http://127.0.0.1:${address.port}`);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  async function post(baseUrl: string, path: string, body: unknown): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('抽成今日项时推一条提醒', async () => {
    const calls: Call[] = [];
    const reminders = new AppleScriptReminderService({
      enabled: true,
      platform: 'darwin',
      execFile: fakeExec(calls),
    });

    await withServer(reminders, async (baseUrl) => {
      await post(baseUrl, '/api/tasks', { title: '要推提醒的任务', kind: 'flexible', weight: 'light' });
      await post(baseUrl, '/api/draw', { date: '2026-12-11' });
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.args[1]).toContain('要推提醒的任务');
  });

  it('手动放进今日不推提醒', async () => {
    const calls: Call[] = [];
    const reminders = new AppleScriptReminderService({
      enabled: true,
      platform: 'darwin',
      execFile: fakeExec(calls),
    });

    await withServer(reminders, async (baseUrl) => {
      const created = await post(baseUrl, '/api/tasks', { title: '手动任务', kind: 'flexible' });
      const task = (await created.json()) as { id: string };
      await post(baseUrl, '/api/draw/specific', { date: '2026-12-11', taskId: task.id });
    });

    expect(calls).toHaveLength(0);
  });

  it('未启用时不推提醒', async () => {
    const calls: Call[] = [];
    const reminders = new AppleScriptReminderService({ enabled: false, execFile: fakeExec(calls) });

    await withServer(reminders, async (baseUrl) => {
      await post(baseUrl, '/api/tasks', { title: '不推的任务', kind: 'flexible', weight: 'light' });
      await post(baseUrl, '/api/draw', { date: '2026-12-11' });
    });

    expect(calls).toHaveLength(0);
  });
});
