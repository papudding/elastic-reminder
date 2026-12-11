import { Router } from 'express';
import { z } from 'zod';
import { taskWeightSchema, type Task } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { HttpError, pathParam } from '../http.js';

const createBodySchema = z
  .object({
    title: z.string().min(1, '标题不能为空').max(200, '标题最多 200 字'),
    note: z.string().max(2000).optional(),
    tags: z.array(z.string().min(1)).max(10).optional(),
    weight: taskWeightSchema.optional(),
    estimatedMinutes: z.number().int().positive().nullable().optional(),
  })
  .strict();

const updateBodySchema = createBodySchema.partial().strict();

/**
 * FR-76 / FR-111：外部 AI 的写入口。可写范围限定为在库的弹性任务，
 * 只能改标题、备注、标签、轻重与预估耗时；状态、进度、周期、设置都碰不到。
 */
export function externalRouter(container: ServerContainer): Router {
  const router = Router();
  const taskPool = container.services.taskPool;

  async function requireWritable(id: string): Promise<Task> {
    const task = await taskPool.getTask(id);
    if (task.kind !== 'flexible' || task.status !== 'pool') {
      throw new HttpError(403, '外部接口只能操作在库的弹性任务');
    }
    return task;
  }

  router.post('/tasks', async (req, res) => {
    const body = createBodySchema.parse(req.body);
    const task = await taskPool.createTask({
      title: body.title,
      note: body.note ?? '',
      kind: 'flexible',
      tags: body.tags ?? [],
      weight: body.weight ?? 'medium',
      estimatedMinutes: body.estimatedMinutes ?? null,
    });
    res.status(201).json(task);
  });

  router.patch('/tasks/:id', async (req, res) => {
    const id = pathParam(req, 'id');
    await requireWritable(id);
    const body = updateBodySchema.parse(req.body);
    res.json(await taskPool.updateTask(id, body));
  });

  router.delete('/tasks/:id', async (req, res) => {
    const id = pathParam(req, 'id');
    await requireWritable(id);
    await taskPool.deleteTask(id);
    res.status(204).end();
  });

  return router;
}
