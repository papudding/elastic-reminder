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
