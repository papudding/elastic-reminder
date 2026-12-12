import { Router } from 'express';
import { z } from 'zod';
import type { ServerContainer } from '../container.js';

const chatBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(2000),
      }),
    )
    .min(1)
    .max(20),
});

/** 对话式操控：模型在服务端调工具，动作直接落到本机数据上。 */
export function chatRouter(container: ServerContainer): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const body = chatBodySchema.parse(req.body);
    if (container.chat === undefined) {
      res.status(503).json({ error: '服务端没配 DEEPSEEK_API_KEY，聊天用不了' });
      return;
    }
    try {
      res.json(await container.chat.ask(body.messages));
    } catch (error) {
      res.status(502).json({ error: `AI 对话失败：${error instanceof Error ? error.message : '未知错误'}` });
    }
  });

  return router;
}
