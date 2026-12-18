import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChatActions } from '../src/chat/actions.js';
import { ChatService } from '../src/chat/chatService.js';
import { createContainer, type ServerContainer } from '../src/container.js';
import { useFixedDate, useRealDate } from './fixedTime.js';

let container: ServerContainer;

beforeEach(() => {
  useFixedDate();
  container = createContainer(':memory:');
});

afterEach(() => {
  useRealDate();
});

describe('AI 工具层保留标签', () => {
  it('假模型调用 task_add 带 tags，落库后标签仍在', async () => {
    const chat = new ChatService({
      actions: createChatActions(container),
      generate: async ({ tools }) => {
        const taskAdd = tools.task_add as unknown as {
          execute: (input: unknown) => Promise<unknown>;
        };
        const result = await taskAdd.execute({
          title: '下班跑步',
          tags: ['健康', '#运动', '工作'],
        });
        expect(result).toMatchObject({ ok: true });
        return { text: '已加好' };
      },
    });

    const reply = await chat.ask([
      { role: 'user', content: '加一条下班跑步，标签健康、运动、工作' },
    ]);

    expect(reply.actions[0]?.name).toBe('task_add');
    const task = (await container.services.taskPool.listPool()).find(
      (item) => item.title === '下班跑步',
    );
    expect(task?.tags).toEqual(['健康', '运动', 'work']);
  });
});
