import { Router } from 'express';
import type { ServerContainer } from '../container.js';

/** 页面级聚合：一次请求拿全任务库要的数据，避免每个区块单独往返。 */
export function pageRouter(container: ServerContainer): Router {
  const router = Router();

  router.get('/pool', async (_req, res, next) => {
    try {
      const [tasks, stale] = await Promise.all([
        container.services.taskPool.listPool(),
        container.services.stale.inspect(),
      ]);
      res.json({ tasks, stale });
    } catch (error: unknown) {
      next(error);
    }
  });

  return router;
}
