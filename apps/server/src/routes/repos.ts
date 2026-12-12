import { Router } from 'express';
import { z } from 'zod';
import {
  dayContextSchema,
  dayPlanSchema,
  localDateSchema,
  settingsSchema,
  taskSchema,
  taskStatusSchema,
  type TaskFilter,
} from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { pathParam } from '../http.js';

const rangeQuerySchema = z.object({
  from: localDateSchema,
  to: localDateSchema,
});

const taskQuerySchema = z.object({
  status: z.string().optional(),
  kind: z.enum(['flexible', 'routine']).optional(),
  tag: z.string().optional(),
  /** 传 'null' 表示只看顶层任务；不传表示不限层级。 */
  parentId: z.string().optional(),
});

function parseTaskFilter(query: unknown): TaskFilter {
  const parsed = taskQuerySchema.parse(query);
  const filter: TaskFilter = {};
  if (parsed.status !== undefined) {
    filter.status = parsed.status
      .split(',')
      .filter((value) => value.length > 0)
      .map((value) => taskStatusSchema.parse(value));
  }
  if (parsed.kind !== undefined) {
    filter.kind = parsed.kind;
  }
  if (parsed.tag !== undefined) {
    filter.tag = parsed.tag;
  }
  if (parsed.parentId !== undefined) {
    filter.parentId = parsed.parentId === 'null' ? null : parsed.parentId;
  }
  return filter;
}

/**
 * 存储层直通接口：浏览器不再本地存数据，所有读写都落到服务端 SQLite。
 * 只做实体级读写，业务规则仍在两边各自的 domain 服务里。
 */
export function reposRouter(container: ServerContainer): Router {
  const router = Router();
  const { tasks, dayPlans, dayContexts, settings } = container.repositories;

  /**
   * today_entries 有指向 day_contexts 的外键，日上下文没建就写计划会失败。
   * 正常流程会先开当天的日上下文；这里兜底补一条默认的，日期按自然周末判断。
   */
  const ensureDayContext = async (date: string): Promise<void> => {
    if ((await dayContexts.get(date)) !== null) {
      return;
    }
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    await dayContexts.save({
      date,
      dayType: weekday === 0 || weekday === 6 ? 'weekend' : 'workday',
      busyBlocks: [],
      cycleOverride: null,
    });
  };

  router.get('/tasks', async (req, res) => {
    // 带了 ids 就按批取；空列表也直接回空，别退化成「列出全部」。
    if (typeof req.query.ids === 'string') {
      const ids = req.query.ids.split(',').filter((id) => id !== '');
      res.json(await tasks.listByIds(ids));
      return;
    }
    res.json(await tasks.list(parseTaskFilter(req.query)));
  });

  router.get('/tasks/:id', async (req, res) => {
    const task = await tasks.get(pathParam(req, 'id'));
    if (task === null) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }
    res.json(task);
  });

  router.post('/tasks', async (req, res) => {
    const task = taskSchema.parse(req.body);
    await tasks.insert(task);
    res.status(201).json(task);
  });

  router.put('/tasks/:id', async (req, res) => {
    const task = taskSchema.parse(req.body);
    if (task.id !== pathParam(req, 'id')) {
      res.status(400).json({ error: '任务 id 与路径不一致' });
      return;
    }
    await tasks.update(task);
    res.json(task);
  });

  router.delete('/tasks/:id', async (req, res) => {
    await tasks.remove(pathParam(req, 'id'));
    res.status(204).end();
  });

  router.get('/day-plans', async (req, res) => {
    const { from, to } = rangeQuerySchema.parse(req.query);
    res.json(await dayPlans.listRange(from, to));
  });

  router.get('/day-plans/:date', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    res.json(await dayPlans.get(date));
  });

  router.put('/day-plans/:date', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    const plan = dayPlanSchema.parse(req.body);
    if (plan.date !== date) {
      res.status(400).json({ error: '日期与路径不一致' });
      return;
    }
    await ensureDayContext(date);
    await dayPlans.save(plan);
    res.status(204).end();
  });

  router.get('/day-contexts', async (req, res) => {
    const { from, to } = rangeQuerySchema.parse(req.query);
    res.json(await dayContexts.listRange(from, to));
  });

  router.get('/day-contexts/:date', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    res.json(await dayContexts.get(date));
  });

  router.put('/day-contexts/:date', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    const context = dayContextSchema.parse(req.body);
    if (context.date !== date) {
      res.status(400).json({ error: '日期与路径不一致' });
      return;
    }
    await dayContexts.save(context);
    res.status(204).end();
  });

  router.get('/settings', async (_req, res) => {
    res.json(await settings.get());
  });

  router.put('/settings', async (req, res) => {
    const parsed = settingsSchema.parse(req.body);
    await settings.save(parsed);
    res.status(204).end();
  });

  return router;
}
