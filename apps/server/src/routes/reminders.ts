import { Router } from 'express';
import { z } from 'zod';
import type { BarkSender } from '../reminders/bark.js';
import type { ReminderStore } from '../reminders/reminderStore.js';

export const REVIEW_NODE_VALUES = ['09:00', '14:00', '17:00', '22:00'] as const;

const scheduleBody = z.object({
  reviewNodes: z.array(z.enum(REVIEW_NODE_VALUES)),
  notificationsEnabled: z.boolean(),
});

export interface ReminderRoutesDeps {
  store: ReminderStore;
  sender: BarkSender;
  clock: { now(): Date };
}

/** FR-50～FR-53：页面把节点时间同步上来，服务端到点自己发 Bark（页面可以关着）。 */
export function remindersRouter(deps: ReminderRoutesDeps): Router {
  const router = Router();

  router.get('/status', async (_req, res) => {
    const state = await deps.store.read();
    res.json({
      configured: deps.sender.configured,
      syncedAt: state.syncedAt,
      reviewNodes: state.reviewNodes,
      notificationsEnabled: state.notificationsEnabled,
    });
  });

  router.put('/schedule', async (req, res) => {
    const body = scheduleBody.parse(req.body);
    const state = await deps.store.saveSchedule(body, deps.clock.now());
    res.json({
      syncedAt: state.syncedAt,
      reviewNodes: state.reviewNodes,
      notificationsEnabled: state.notificationsEnabled,
    });
  });

  router.post('/test', async (_req, res) => {
    if (!deps.sender.configured) {
      res.status(409).json({ error: '没配 Bark：给服务端设 BARK_KEY（可选 BARK_SERVER）' });
      return;
    }
    const ok = await deps.sender.send({ title: '弹性任务清单', body: '测试通知：提醒已接通', node: null });
    res.json({ ok, reason: ok ? null : deps.sender.lastError });
  });

  return router;
}
