import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

function matches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 配了 token 时，除健康检查外的 /api 请求都要带 Authorization: Bearer <token>。 */
export function createAuthMiddleware(token: string | null) {
  return function authMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (token === null || req.path === '/health') {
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
