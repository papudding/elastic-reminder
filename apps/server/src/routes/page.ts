import { Router } from 'express';
import { localDateSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';

function localDateOf(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 页面级聚合：一次请求拿全任务库要的数据，避免每个区块单独往返。 */
export function pageRouter(container: ServerContainer): Router {
  const router = Router();

  router.get('/pool', async (req, res, next) => {
    try {
      // 任务库徽标读的是任务状态；旧数据里可能有「条目已经在今日、状态还写着在库」，
      // 读之前先按客户端给的本地日期对一次账，否则卡片会显示「在库」并给出会冲突的动作。
      const date =
        req.query.date === undefined ? localDateOf() : localDateSchema.parse(String(req.query.date));
      await container.services.today.syncTodayStatus(date);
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
      const [items, context, tasks, stats, acks, settings] = await Promise.all([
        container.services.today.getToday(date),
        container.services.dayContext.getContext(date),
        container.services.taskPool.listPool(),
        container.services.stats.weeklyCompletion(date, date),
        container.acks.listByDate(date),
        container.services.settings.getSettings(),
      ]);
      res.json({
        items,
        context,
        tasks,
        doneToday: stats[0]?.completedCount ?? 0,
        acks,
        settings,
      });
    } catch (error: unknown) {
      next(error);
    }
  });

  return router;
}
