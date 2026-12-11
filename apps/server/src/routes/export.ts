import { Router } from 'express';
import type { ServerContainer } from '../container.js';

export function exportRouter(container: ServerContainer): Router {
  const router = Router();
  const { exportService } = container.services;

  router.get('/', async (_req, res) => {
    res.setHeader('content-disposition', 'attachment; filename="elastic-reminder-export.json"');
    res.json(await exportService.exportAll());
  });

  return router;
}