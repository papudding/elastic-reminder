import { Router } from 'express';
import type { ServerContainer } from '../container.js';
import { pathParam } from '../http.js';

export function staleRouter(container: ServerContainer): Router {
  const router = Router();
  const { stale } = container.services;

  router.get('/remind', async (_req, res) => {
    res.json(await stale.listRemindCandidates());
  });

  router.get('/sweep', async (_req, res) => {
    res.json(await stale.quarterlySweep());
  });

  router.post('/freeze', async (_req, res) => {
    res.json(await stale.freezeStale());
  });

  router.post('/:taskId/unfreeze', async (req, res) => {
    res.json(await stale.unfreeze(pathParam(req, 'taskId')));
  });

  return router;
}