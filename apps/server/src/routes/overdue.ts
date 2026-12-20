import { Router } from 'express';
import type { ServerContainer } from '../container.js';
import { countsAsOverdue } from '../overdue/overdueRun.js';

/** 首页提示用：今天被判逾期的任务（按 24:00 结算）。 */
export function overdueRouter(container: ServerContainer): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const date = String(req.query.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: '日期格式不对' });
      return;
    }
    const tasks = await container.services.taskPool.listPool();
    const counted = tasks
      .filter((task) => task.overdueCountedOn === date && countsAsOverdue(task))
      .map((task) => ({ id: task.id, title: task.title, overdueCount: task.overdueCount ?? 0 }));
    res.json({ date, countedToday: counted.length, tasks: counted });
  });

  return router;
}
