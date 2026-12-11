import { ZodError } from 'zod';

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

export class NotImplementedError extends DomainError {
  constructor(what: string) {
    super(`未实现：${what}`);
    this.name = 'NotImplementedError';
  }
}

export class NotFoundError extends DomainError {
  constructor(what: string) {
    super(`未找到：${what}`);
    this.name = 'NotFoundError';
  }
}

export class InvalidTransitionError extends DomainError {
  constructor(from: string, to: string) {
    super(`不允许的状态流转：${from} → ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

/** 给界面用的错误文案：校验错误只取第一条，避免把 zod 的原始结构抛给用户。 */
export function toUserMessage(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? '输入不合法';
  }
  return error instanceof Error ? error.message : '操作失败';
}
