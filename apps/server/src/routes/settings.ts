import { Router } from 'express';
import { settingsSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';

export function settingsRouter(container: ServerContainer): Router {
  const router = Router();
  const settings = container.services.settings;

  router.get('/', async (_req, res) => {
    res.json(await settings.getSettings());
  });

  router.put('/', async (req, res) => {
    const patch = settingsSchema.partial().parse(req.body);
    res.json(await settings.updateSettings(patch));
  });

  return router;
}
