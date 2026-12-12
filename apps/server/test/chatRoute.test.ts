import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer, type ServerContainer } from '../src/container.js';
import type { ChatService } from '../src/chat/chatService.js';

let server: Server;
let baseUrl: string;
let container: ServerContainer;

async function start(withChat: boolean): Promise<void> {
  container = createContainer(':memory:');
  if (withChat) {
    container.chat = {
      ask: async (messages) => ({
        reply: `收到 ${messages.length} 句`,
        actions: [{ name: 'task_add', summary: '已加入任务库「写周报」' }],
      }),
    } as ChatService;
  }
  const app = createApp(container);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function stop(): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

async function post(body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  await start(true);
});

afterEach(async () => {
  await stop();
});

describe('POST /api/chat', () => {
  it('把对话转给服务并回传动作', async () => {
    const response = await post({ messages: [{ role: 'user', content: '帮我加一条写周报' }] });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { reply: string; actions: { summary: string }[] };
    expect(body.reply).toBe('收到 1 句');
    expect(body.actions[0]?.summary).toContain('写周报');
  });

  it('没配 key 时回 503', async () => {
    await stop();
    await start(false);
    const response = await post({ messages: [{ role: 'user', content: '你好' }] });
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('DEEPSEEK_API_KEY');
  });

  it('消息体不合法时回 400', async () => {
    const response = await post({ messages: [] });
    expect(response.status).toBe(400);
  });
});
