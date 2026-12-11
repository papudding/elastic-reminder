import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function matches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * 配了 token 时，除健康检查与外部接口外的 /api 请求都要带
 * Authorization: Bearer <token>；外部接口有自己的 token 与更窄的范围。
 */
export function createAuthMiddleware(token: string | null) {
  return function authMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (token === null || req.path === '/health' || req.path.startsWith('/external')) {
      next();
      return;
    }
    const header = req.header('authorization') ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!matches(provided, token)) {
      res.status(401).json({ error: '未授权' });
      return;
    }
    next();
  };
}

/** FR-111：外部 AI 接口的独立鉴权；没配 token 就整体不可用。 */
export function createExternalAuthMiddleware(token: string | null) {
  return function externalAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (token === null) {
      res.status(503).json({ error: '未配置外部接口（ELASTIC_REMINDER_EXTERNAL_TOKEN）' });
      return;
    }
    const header = req.header('authorization') ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!matches(provided, token)) {
      res.status(401).json({ error: '未授权' });
      return;
    }
    next();
  };
}
