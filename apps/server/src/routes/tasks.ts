import { Router } from 'express';
import {
  createTaskInputSchema,
  setProgressInputSchema,
  toggleSubtaskInputSchema,
  updateTaskInputSchema,
} from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { pathParam } from '../http.js';

export function tasksRouter(container: ServerContainer): Router {
  const router = Router();
  const taskPool = container.services.taskPool;

  router.get('/', async (_req, res) => {
    res.json(await taskPool.listPool());
  });

  router.get('/:id', async (req, res) => {
    res.json(await taskPool.getTask(pathParam(req, 'id')));
  });

  router.post('/', async (req, res) => {
    const input = createTaskInputSchema.parse(req.body);
    res.status(201).json(await taskPool.createTask(input));
  });

  router.patch('/:id', async (req, res) => {
    const input = updateTaskInputSchema.parse(req.body);
    res.json(await taskPool.updateTask(pathParam(req, 'id'), input));
  });

  router.delete('/:id', async (req, res) => {
    await taskPool.deleteTask(pathParam(req, 'id'));
    res.status(204).end();
  });

  router.post('/:id/subtasks', async (req, res) => {
    const input = createTaskInputSchema.parse(req.body);
    res.status(201).json(await taskPool.addSubtask(pathParam(req, 'id'), input));
  });

  router.patch('/:id/subtask-done', async (req, res) => {
    const input = toggleSubtaskInputSchema.parse(req.body);
    res.json(await taskPool.toggleSubtask(pathParam(req, 'id'), input.done));
  });

  router.patch('/:id/progress', async (req, res) => {
    const input = setProgressInputSchema.parse(req.body);
    res.json(await taskPool.setProgress(pathParam(req, 'id'), input.progress));
  });

  return router;
}
