import { Router } from 'express';
import { config } from '../config.js';
import type { ServerContainer } from '../container.js';

export function advisorRouter(container: ServerContainer): Router {
  const router = Router();
  const { settings } = container.services;

  router.get('/status', async (_req, res) => {
    const current = await settings.getSettings();
    res.json({
      configured: container.advisor !== undefined,
      model: config.deepseek.model,
      engine: current.drawEngine,
    });
  });

  return router;
}