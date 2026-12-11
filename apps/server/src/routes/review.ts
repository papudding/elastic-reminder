import { Router } from 'express';
import { z } from 'zod';
import { localDateSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';

const runBodySchema = z.object({
  node: z.enum(['09:00', '14:00', '17:00', '22:00']),
  date: localDateSchema,
});

export function reviewRouter(container: ServerContainer): Router {
  const router = Router();
  const { reviewNode } = container.services;

  router.post('/run', async (req, res) => {
    const { node, date } = runBodySchema.parse(req.body);
    res.json(await reviewNode.runNode(node, date));
  });

  return router;
}