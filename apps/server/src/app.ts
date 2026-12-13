import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type Express } from 'express';
import { createAuthMiddleware, createExternalAuthMiddleware } from './auth.js';
import type { ServerContainer } from './container.js';
import { errorHandler } from './http.js';
import { advisorRouter } from './routes/advisor.js';
import { adminRouter } from './routes/admin.js';
import { chatRouter } from './routes/chat.js';
import { dayContextRouter } from './routes/dayContext.js';
import { drawRouter } from './routes/draw.js';
import { exportRouter } from './routes/export.js';
import { externalRouter } from './routes/external.js';
import { importRouter } from './routes/import.js';
import { healthRouter } from './routes/health.js';
import { ackRouter, createAckPageHandler } from './routes/ack.js';
import { remindersViewRouter } from './routes/remindersView.js';
import { overdueRouter } from './routes/overdue.js';
import type { AckStore } from './ack/store.js';
import { reviewRouter } from './routes/review.js';
import { remindersRouter } from './routes/reminders.js';
import { reposRouter } from './routes/repos.js';
import { pageRouter } from './routes/page.js';
import { routinesRouter } from './routes/routines.js';
import { scheduleRouter } from './routes/schedule.js';
import { settingsRouter } from './routes/settings.js';
import { staleRouter } from './routes/stale.js';
import { statsRouter } from './routes/stats.js';
import { tasksRouter } from './routes/tasks.js';
import { todayRouter } from './routes/today.js';
import type { BarkSender } from './reminders/bark.js';
import type { ReminderStore } from './reminders/reminderStore.js';
import { Router } from 'express';

export interface NotificationDeps {
  store: ReminderStore;
  sender: BarkSender;
}

export function createApp(
  container: ServerContainer,
  options: {
    token?: string | null;
    externalToken?: string | null;
    notifications?: NotificationDeps;
    /** 有前端构建产物时由服务端托管，省掉单独的静态服务器。 */
    webDist?: string;
    /** 固定项到点提醒：确认账本 + 链接签名密钥。 */
    ack?: { store: AckStore; secret: string; publicUrl?: string | null };
    /** 注入时钟，测试里固定“现在”。 */
    clock?: { now: () => Date };
  } = {},
): Express {
  const app = express();
  app.use(express.json());
  app.use('/api', createAuthMiddleware(options.token ?? null));
  app.use(
    '/api/external',
    createExternalAuthMiddleware(options.externalToken ?? null),
    externalRouter(container),
  );
  if (options.notifications !== undefined && options.ack !== undefined) {
  app.use(
    '/api/external/reminders',
    createExternalAuthMiddleware(options.externalToken ?? null),
    remindersViewRouter({
      container,
      store: options.notifications!.store,
      secret: options.ack!.secret,
      publicUrl: options.ack!.publicUrl ?? null,
      clock: options.clock ?? { now: () => new Date() },
    }),
  );
  }

  app.use('/api/health', healthRouter());
  app.use('/api/overdue', overdueRouter(container));
  app.use('/api/ack', ackRouter(container));
  app.use('/api/tasks', tasksRouter(container));
  app.use('/api/routines', routinesRouter(container));
  app.use('/api/today', todayRouter(container));
  app.use('/api/draw', drawRouter(container));
  app.use('/api/day-context', dayContextRouter(container));
  app.use('/api/settings', settingsRouter(container));
  app.use('/api/review', reviewRouter(container));
  app.use('/api/stale', staleRouter(container));
  app.use('/api/stats', statsRouter(container));
  app.use('/api/export', exportRouter(container));
  app.use('/api/import', importRouter(container));
  app.use('/api/schedule', scheduleRouter(container));
  app.use('/api/advisor', advisorRouter(container));
  app.use('/api/chat', chatRouter(container));
  app.use('/api/admin', adminRouter(container));
  /** 浏览器端的本地优先改为服务端存储后，实体级读写走这里。 */
  app.use('/api/repos', reposRouter(container));
  app.use('/api/page', pageRouter(container));
  app.use(
    '/api/reminders',
    options.notifications === undefined
      ? Router().use((_req, res) => {
          res.status(503).json({ error: '提醒调度未启用' });
        })
      : remindersRouter({ ...options.notifications, clock: options.clock ?? { now: () => new Date() } }),
  );

  if (options.ack !== undefined) {
    const confirm = createAckPageHandler({
      store: options.ack.store,
      secret: options.ack.secret,
      publicUrl: options.ack.publicUrl,
    });
    // 通知里点进来的链接：签名本身就是凭证，不能再要求 token。
    app.get('/ack/:date/:entryId', (req, res) => {
      const result = confirm(req.params.date ?? '', req.params.entryId ?? '', String(req.query.t ?? ''));
      res.status(result.status).type('html').send(result.html);
    });
  }

  const webIndex = options.webDist === undefined ? null : join(options.webDist, 'index.html');
  if (options.webDist !== undefined && webIndex !== null && existsSync(webIndex)) {
    app.use(express.static(options.webDist, { index: 'index.html' }));
    // /api 之外的前端路由都回 index.html；接口仍走上面的 404。
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(webIndex);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: '接口不存在' });
  });
  app.use(errorHandler);

  return app;
}
