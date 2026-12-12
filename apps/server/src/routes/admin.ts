import { Router } from 'express';
import { z } from 'zod';
import type { ServerContainer } from '../container.js';
import { ADMIN_ENV_KEYS } from '../admin/envFile.js';

const envPatchSchema = z
  .object(
    Object.fromEntries(ADMIN_ENV_KEYS.map((key) => [key, z.string().max(400).optional()])) as Record<
      (typeof ADMIN_ENV_KEYS)[number],
      z.ZodOptional<z.ZodString>
    >,
  )
  .strict();

const logsQuerySchema = z.object({ lines: z.coerce.number().int().min(10).max(500).default(200) });

/** 运维面板：状态、日志、.env、重启。默认只在本机/内网暴露，token 可选。 */
export function adminRouter(container: ServerContainer): Router {
  const router = Router();
  const token = process.env.ELASTIC_REMINDER_ADMIN_TOKEN ?? null;

  router.use((req, res, next) => {
    if (token === null) {
      next();
      return;
    }
    if (req.header('x-admin-token') === token) {
      next();
      return;
    }
    res.status(401).json({ error: '缺少或错误的 x-admin-token' });
  });

  router.get('/overview', async (_req, res) => {
    res.json(await container.admin.overview());
  });

  router.get('/logs', async (req, res) => {
    const { lines } = logsQuerySchema.parse(req.query);
    try {
      res.json(await container.admin.logs(lines));
    } catch (error) {
      res.status(502).json({ error: error instanceof Error ? error.message : '读日志失败' });
    }
  });

  router.get('/env', (_req, res) => {
    res.json({ items: container.admin.env() });
  });

  router.put('/env', (req, res) => {
    const patch = envPatchSchema.parse(req.body);
    res.json(container.admin.saveEnv(patch));
  });

  router.post('/restart', async (_req, res) => {
    const result = await container.admin.restart();
    res.status(result.ok ? 202 : 501).json(result);
  });

  return router;
}
