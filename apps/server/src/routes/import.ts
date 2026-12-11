import { Router } from 'express';
import type { ServerContainer } from '../container.js';

export function importRouter(container: ServerContainer): Router {
  const router = Router();
  const { importService } = container.services;

  /** NFR-06：把导出文件导回来；同 id 覆盖，本地其余数据保留。 */
  router.post('/', async (req, res) => {
    res.json(await importService.importBundle(req.body));
  });

  return router;
}
