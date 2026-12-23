/**
 * 页签级读取锁与刷新失败提示的滚动补偿纯函数（不依赖 React，便于 node 环境单测）。
 * 锁用同步容器置位：同一 tick 的第二次触发也必须立刻看到占用，不能依赖异步渲染后的 state。
 */

export type RefreshHandler = () => Promise<void> | void;
export type ReadOutcome = 'done' | 'skipped';

export interface TabLockCoordinator {
  isBusy(tab: string): boolean;
  tryAcquire(tab: string): boolean;
  release(tab: string): void;
  registerHandler(tab: string, handler: RefreshHandler | null): void;
  runRead(tab: string, read: () => Promise<unknown>): Promise<ReadOutcome>;
  requestRefresh(tab: string): Promise<ReadOutcome>;
  subscribe(listener: () => void): () => void;
}

export function createTabLockCoordinator(): TabLockCoordinator {
  const locked = new Set<string>();
  const handlers = new Map<string, RefreshHandler>();
  const listeners = new Set<() => void>();

  const emit = (): void => {
    listeners.forEach((listener) => listener());
  };

  const isBusy = (tab: string): boolean => locked.has(tab);

  const tryAcquire = (tab: string): boolean => {
    if (locked.has(tab)) {
      return false;
    }
    locked.add(tab);
    emit();
    return true;
  };

  const release = (tab: string): void => {
    if (!locked.delete(tab)) {
      return;
    }
    emit();
  };

  const registerHandler = (tab: string, handler: RefreshHandler | null): void => {
    if (handler === null) {
      handlers.delete(tab);
    } else {
      handlers.set(tab, handler);
    }
  };

  /** 自动读取与写后重读：锁已占用就跳过本轮，读取失败原样抛给调用方决定怎么写提示。 */
  const runRead = async (tab: string, read: () => Promise<unknown>): Promise<ReadOutcome> => {
    if (!tryAcquire(tab)) {
      return 'skipped';
    }
    try {
      await read();
      return 'done';
    } finally {
      release(tab);
    }
  };

  /** 外壳刷新按钮：锁已占用就忽略本次触发，否则调用该页签最新登记的处理器。 */
  const requestRefresh = async (tab: string): Promise<ReadOutcome> => {
    if (!tryAcquire(tab)) {
      return 'skipped';
    }
    try {
      const handler = handlers.get(tab);
      if (handler !== undefined) {
        try {
          await handler();
        } catch {
          // 处理器自己把失败写回页面；这里兜底避免点击处理留下未处理的 Promise 拒绝。
        }
      }
      return 'done';
    } finally {
      release(tab);
    }
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { isBusy, tryAcquire, release, registerHandler, runRead, requestRefresh, subscribe };
}

export interface ScrollCompensationInput {
  scrollY: number;
  beforeTop: number;
  afterTop: number;
  inserted: boolean;
}

/**
 * 提示条插入/移除后的滚动补偿位移（传给 window.scrollBy 的 top；0 表示不滚动）。
 * 锚点是插入点下方首个可见内容块：delta = afterTop − beforeTop，插入为正（向下滚）、移除为负（向上滚）。
 */
export function scrollCompensation({
  scrollY,
  beforeTop,
  afterTop,
  inserted,
}: ScrollCompensationInput): number {
  if (scrollY <= 0) {
    return 0;
  }
  // 无提示条状态下插入点在视口内或下方：不滚动，保持 scrollY 不变。
  const restingTop = inserted ? beforeTop : afterTop;
  if (restingTop >= 0) {
    return 0;
  }
  const delta = afterTop - beforeTop;
  if (Math.abs(delta) <= 1) {
    return 0;
  }
  return delta;
}
