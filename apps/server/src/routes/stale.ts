import { Router } from 'express';
import type { ServerContainer } from '../container.js';

export function staleRouter(container: ServerContainer): Router {
  const router = Router();
  const { stale } = container.services;

  router.get('/remind', async (_req, res) => {
    res.json(await stale.listRemindCandidates());
  });

  router.get('/sweep', async (_req, res) => {
    res.json(await stale.quarterlySweep());
  });

  return router;
}