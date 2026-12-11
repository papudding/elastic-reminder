import { Router } from 'express';
import { z } from 'zod';
import { createTaskInputSchema, localDateSchema, updateTaskInputSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { pathParam } from '../http.js';

const materializeBodySchema = z.object({ date: localDateSchema });
const skipsQuerySchema = z.object({ from: localDateSchema, to: localDateSchema });

export function routinesRouter(container: ServerContainer): Router {
  const router = Router();
  const routines = container.services.routines;

  router.get('/', async (_req, res) => {
    res.json(await routines.listRoutines());
  });

  router.post('/', async (req, res) => {
    const input = createTaskInputSchema.parse(req.body);
    res.status(201).json(await routines.createRoutine(input));
  });

  router.get('/skips', async (req, res) => {
    const { from, to } = skipsQuerySchema.parse(req.query);
    res.json(await routines.skipCounts(from, to));
  });

  router.post('/materialize', async (req, res) => {
    const { date } = materializeBodySchema.parse(req.body);
    res.json(await routines.materializeForDate(date));
  });

  router.patch('/:id', async (req, res) => {
    const input = updateTaskInputSchema.parse(req.body);
    res.json(await routines.updateRoutine(pathParam(req, 'id'), input));
  });

  router.post('/:id/demote', async (req, res) => {
    res.json(await routines.demoteToFlexible(pathParam(req, 'id')));
  });

  router.delete('/:id', async (req, res) => {
    await routines.deleteRoutine(pathParam(req, 'id'));
    res.status(204).end();
  });

  return router;
}
