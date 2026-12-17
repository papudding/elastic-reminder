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
import type { DrawAdvisor } from '../advisor.js';
import type { DrawSuggestion, TaskIntent } from '@elastic-reminder/domain';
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
        rejectedToday: z.boolean().default(false),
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
      acceptsRequestKey: false,
      model: config.deepseek.model,
      engine: current.drawEngine,
    });
  });

  /**
   * FR-17 / FR-70：无状态抽取建议。手机端把本地候选发过来，服务端只问模型、
   * 不读写任务库；模型输出仍由调用方按候选校验后落库。
   */
  /** 顾问只用服务端 DEEPSEEK_API_KEY：页面不再带 key，带来的也要忽略。 */
  function advisorFrom(): DrawAdvisor | undefined {
    return container.resolveAdvisor();
  }

  router.post('/draw', async (req, res) => {
    const body = drawBodySchema.parse(req.body);
    if (body.candidates.length === 0) {
      res.json({ suggestions: [] });
      return;
    }
    const advisor = advisorFrom();
    if (advisor === undefined) {
      res.status(503).json({ error: '未配置 AI 服务：服务端没有 DEEPSEEK_API_KEY，抽取走规则' });
      return;
    }
    // 排布窗口和午休由服务端设置补齐：页面只传当天忙碌时段，不再自己猜窗口。
    const scheduling = await settings.getSettings();
    let suggestions: DrawSuggestion[];
    try {
      suggestions = await advisor.recommendFromCandidates({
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
        scheduling,
        now: new Date(),
      });
    } catch (error) {
      res.status(502).json({ error: `AI 服务调用失败：${error instanceof Error ? error.message : '未知错误'}` });
      return;
    }
    res.json({ suggestions });
  });

  /**
   * FR-75：无状态指令解析。只把库里的任务 id / 标题 / 种类 / 状态发给模型用于定位，
   * 意图由手机端确认后自行落库。
   */
  router.post('/parse', async (req, res) => {
    const body = parseBodySchema.parse(req.body);
    const advisor = advisorFrom();
    if (advisor === undefined) {
      res.status(503).json({ error: '未配置 AI 服务：服务端没有 DEEPSEEK_API_KEY，抽取走规则' });
      return;
    }
    let intents: TaskIntent[];
    try {
      intents = await advisor.parseInstruction({ text: body.text, tasks: body.tasks });
    } catch (error) {
      res.status(502).json({ error: `AI 服务调用失败：${error instanceof Error ? error.message : '未知错误'}` });
      return;
    }
    res.json({ intents });
  });

  return router;
}
