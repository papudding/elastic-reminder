import { Router } from 'express';
import { z } from 'zod';
import {
  busyBlockSchema,
  dayContextSchema,
  dayTypeSchema,
  historySummarySchema,
  rhythmHintSchema,
  localDateSchema,
  taskKindSchema,
  taskStatusSchema,
  taskWeightSchema,
} from '@elastic-reminder/domain';
import { config } from '../config.js';
import type { ServerContainer } from '../container.js';

const MAX_CANDIDATES = 50;
const MAX_PARSE_TASKS = 200;

const drawBodySchema = z.object({
  date: localDateSchema,
  count: z.number().int().min(1).max(5),
  dayType: dayTypeSchema,
  busyBlocks: z.array(busyBlockSchema).default([]),
  history: historySummarySchema.nullable().optional(),
  rhythm: z.array(rhythmHintSchema).max(5).nullable().optional(),
  candidates: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1).max(200),
        weight: taskWeightSchema,
        tags: z.array(z.string().min(1)).default([]),
        estimatedMinutes: z.number().int().positive().nullable().default(null),
        progress: z.number().int().min(0).max(100).default(0),
      }),
    )
    .max(MAX_CANDIDATES),
});

const parseBodySchema = z.object({
  text: z.string().min(1).max(500),
  tasks: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1).max(200),
        kind: taskKindSchema,
        status: taskStatusSchema,
      }),
    )
    .max(MAX_PARSE_TASKS),
});

export function advisorRouter(container: ServerContainer): Router {
  const router = Router();
  const { settings } = container.services;

  router.get('/status', async (_req, res) => {
    const current = await settings.getSettings();
    res.json({
      configured: container.advisor !== undefined,
      model: config.deepseek.model,
      engine: current.drawEngine,
    });
  });

  /**
   * FR-17 / FR-70：无状态抽取建议。手机端把本地候选发过来，服务端只问模型、
   * 不读写任务库；模型输出仍由调用方按候选校验后落库。
   */
  router.post('/draw', async (req, res) => {
    const body = drawBodySchema.parse(req.body);
    if (body.candidates.length === 0) {
      res.json({ suggestions: [] });
      return;
    }
    const advisor = container.advisor;
    if (advisor === undefined) {
      res.status(503).json({ error: '未配置 AI 服务（DEEPSEEK_API_KEY）' });
      return;
    }
    const suggestions = await advisor.recommendFromCandidates({
      date: body.date,
      candidates: body.candidates,
      context: dayContextSchema.parse({
        date: body.date,
        dayType: body.dayType,
        busyBlocks: body.busyBlocks,
        cycleOverride: null,
      }),
      count: body.count,
      history: body.history,
      rhythm: body.rhythm,
    });
    res.json({ suggestions });
  });

  /**
   * FR-75：无状态指令解析。只把库里的任务 id / 标题 / 种类 / 状态发给模型用于定位，
   * 意图由手机端确认后自行落库。
   */
  router.post('/parse', async (req, res) => {
    const body = parseBodySchema.parse(req.body);
    const advisor = container.advisor;
    if (advisor === undefined) {
      res.status(503).json({ error: '未配置 AI 服务（DEEPSEEK_API_KEY）' });
      return;
    }
    const intents = await advisor.parseInstruction({ text: body.text, tasks: body.tasks });
    res.json({ intents });
  });

  return router;
}
