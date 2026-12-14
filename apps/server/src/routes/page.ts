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

  router.get('/today', async (req, res, next) => {
    try {
      const date = String(req.query.date ?? '');
      if (date === '') {
        res.status(400).json({ error: '缺少 date' });
        return;
      }
      // 先把今天开出来（投放固定项、抽卡、回收），再排时段——都在服务端做，客户端只需一个来回。
      await container.services.dailyFlow.openDay(date, { respectManualReturn: true });
      await container.services.schedule.recommendSlots(date);
      const [items, context, tasks, stats, acks] = await Promise.all([
        container.services.today.getToday(date),
        container.services.dayContext.getContext(date),
        container.services.taskPool.listPool(),
        container.services.stats.weeklyCompletion(date, date),
        container.acks.listByDate(date),
      ]);
      res.json({
        items,
        context,
        tasks,
        doneToday: stats[0]?.completedCount ?? 0,
        acks,
      });
    } catch (error: unknown) {
      next(error);
    }
  });

  return router;
}
