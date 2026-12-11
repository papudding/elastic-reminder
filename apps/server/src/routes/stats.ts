import { Router } from 'express';
import { z } from 'zod';
import { localDateSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';

const rangeQuerySchema = z.object({ from: localDateSchema, to: localDateSchema });

export function statsRouter(container: ServerContainer): Router {
  const router = Router();
  const { stats } = container.services;

  router.get('/weekly', async (req, res) => {
    const { from, to } = rangeQuerySchema.parse(req.query);
    res.json(await stats.weeklyCompletion(from, to));
  });

  router.get('/health', async (_req, res) => {
    res.json(await stats.poolHealth());
  });

  return router;
}