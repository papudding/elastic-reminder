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
  runLatest(tab: string, read: () => Promise<unknown>): Promise<ReadOutcome>;
  requestRefresh(tab: string): Promise<ReadOutcome>;
  subscribe(listener: () => void): () => void;
}

interface PendingLatest {
  read: () => Promise<unknown>;
  resolve: (outcome: ReadOutcome) => void;
  reject: (reason: unknown) => void;
  generation: number;
}

export function createTabLockCoordinator(): TabLockCoordinator {
  const locked = new Set<string>();
  const handlers = new Map<string, RefreshHandler>();
  const pendingLatest = new Map<string, PendingLatest>();
  // 每个页签最新参数读取的代号：参数变更即递增，旧代号的失败按 skipped 结算，不写回新界面。
  const latestGeneration = new Map<string, number>();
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

  const nextGeneration = (tab: string): number => {
    const generation = (latestGeneration.get(tab) ?? 0) + 1;
    latestGeneration.set(tab, generation);
    return generation;
  };

  const isCurrentGeneration = (tab: string, generation: number): boolean =>
    latestGeneration.get(tab) === generation;

  /** 锁仍由调用方持有时执行：先补跑期间登记的最新待补读（只保留最新一次），再交由调用方释放锁。 */
  const drainLatest = async (tab: string): Promise<void> => {
    let next = pendingLatest.get(tab);
    while (next !== undefined) {
      pendingLatest.delete(tab);
      const entry = next;
      try {
        await entry.read();
        entry.resolve('done');
      } catch (reason) {
        // 补跑期间已有更新参数的读取进场：被取代参数的失败按 skipped 结算，不覆盖新参数界面。
        if (isCurrentGeneration(tab, entry.generation)) {
          entry.reject(reason);
        } else {
          entry.resolve('skipped');
        }
      }
      next = pendingLatest.get(tab);
    }
  };

  const runExclusive = async (tab: string, read: () => Promise<unknown>): Promise<ReadOutcome> => {
    try {
      await read();
      return 'done';
    } finally {
      await drainLatest(tab);
      release(tab);
    }
  };

  /** 自动读取与写后重读：锁已占用就跳过本轮，读取失败原样抛给调用方决定怎么写提示。 */
  const runRead = async (tab: string, read: () => Promise<unknown>): Promise<ReadOutcome> => {
    if (!tryAcquire(tab)) {
      return 'skipped';
    }
    return runExclusive(tab, read);
  };

  /** 参数读取的执行体：失败时若已有更新参数进场，按 skipped 结算；否则原样拒绝给页面写提示。 */
  const runLatestExclusive = async (
    tab: string,
    read: () => Promise<unknown>,
    generation: number,
  ): Promise<ReadOutcome> => {
    try {
      await read();
      return 'done';
    } catch (reason) {
      if (!isCurrentGeneration(tab, generation)) {
        return 'skipped';
      }
      throw reason;
    } finally {
      await drainLatest(tab);
      release(tab);
    }
  };

  /**
   * 参数变更（日期、时间范围等）驱动的读取：最新参数必须落到界面。
   * 锁空闲立即执行；锁被占用时登记为最新待补读，当前读取结束后自动补跑最新闭包。
   * 被更新一次待补读取代的旧待补读按 skipped 结算，不执行。
   */
  const runLatest = (tab: string, read: () => Promise<unknown>): Promise<ReadOutcome> => {
    const generation = nextGeneration(tab);
    if (!tryAcquire(tab)) {
      const superseded = pendingLatest.get(tab);
      if (superseded !== undefined) {
        superseded.resolve('skipped');
      }
      return new Promise<ReadOutcome>((resolve, reject) => {
        pendingLatest.set(tab, { read, resolve, reject, generation });
      });
    }
    return runLatestExclusive(tab, read, generation);
  };

  /** 外壳刷新按钮：锁已占用就忽略本次触发，否则调用该页签最新登记的处理器。 */
  const requestRefresh = async (tab: string): Promise<ReadOutcome> => {
    if (!tryAcquire(tab)) {
      return 'skipped';
    }
    return runExclusive(tab, async () => {
      const handler = handlers.get(tab);
      if (handler !== undefined) {
        try {
          await handler();
        } catch {
          // 处理器自己把失败写回页面；这里兜底避免点击处理留下未处理的 Promise 拒绝。
        }
      }
    });
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { isBusy, tryAcquire, release, registerHandler, runRead, runLatest, requestRefresh, subscribe };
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
