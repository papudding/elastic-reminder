import { Router } from 'express';
import { z } from 'zod';
import { localDateSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';

const drawBodySchema = z.object({
  date: localDateSchema,
  count: z.number().int().min(1).max(5).optional(),
});

export function drawRouter(container: ServerContainer): Router {
  const router = Router();
  const draw = container.services.draw;

  router.get('/candidates', async (_req, res) => {
    res.json(await draw.listCandidates());
  });

  router.post('/', async (req, res) => {
    const body = drawBodySchema.parse(req.body);
    res.status(201).json(await draw.draw(body.date, { count: body.count }));
  });

  return router;
}
