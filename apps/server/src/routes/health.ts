import { Router } from 'express';

export function healthRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ status: 'ok', service: 'elastic-reminder-server' });
  });

  return router;
}
