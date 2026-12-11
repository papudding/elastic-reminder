import express, { type Express } from 'express';
import { createAuthMiddleware, createExternalAuthMiddleware } from './auth.js';
import type { ServerContainer } from './container.js';
import { errorHandler } from './http.js';
import { advisorRouter } from './routes/advisor.js';
import { dayContextRouter } from './routes/dayContext.js';
import { drawRouter } from './routes/draw.js';
import { exportRouter } from './routes/export.js';
import { externalRouter } from './routes/external.js';
import { importRouter } from './routes/import.js';
import { healthRouter } from './routes/health.js';
import { reviewRouter } from './routes/review.js';
import { routinesRouter } from './routes/routines.js';
import { scheduleRouter } from './routes/schedule.js';
import { settingsRouter } from './routes/settings.js';
import { staleRouter } from './routes/stale.js';
import { statsRouter } from './routes/stats.js';
import { tasksRouter } from './routes/tasks.js';
import { todayRouter } from './routes/today.js';

export function createApp(
  container: ServerContainer,
  options: { token?: string | null; externalToken?: string | null } = {},
): Express {
  const app = express();
  app.use(express.json());
  app.use('/api', createAuthMiddleware(options.token ?? null));
  app.use(
    '/api/external',
    createExternalAuthMiddleware(options.externalToken ?? null),
    externalRouter(container),
  );

  app.use('/api/health', healthRouter());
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

  app.use((_req, res) => {
    res.status(404).json({ error: '接口不存在' });
  });
  app.use(errorHandler);

  return app;
}
