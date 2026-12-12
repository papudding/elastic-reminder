import { Router } from 'express';
import { localDateSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { pathParam } from '../http.js';

export function scheduleRouter(container: ServerContainer): Router {
  const router = Router();
  const { schedule } = container.services;

  router.post('/:date', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    res.json(await schedule.recommendSlots(date, { replan: req.body?.replan === true }));
  });

  return router;
}