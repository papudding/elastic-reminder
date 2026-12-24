import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { TabKey } from './tabs';
import {
  createTabLockCoordinator,
  type ReadOutcome,
  type RefreshHandler,
  type TabLockCoordinator,
} from './refreshLock';

interface RefreshValue {
  version: number;
  bump: () => void;
}

const RefreshContext = createContext<RefreshValue>({ version: 0, bump: () => undefined });
const CoordinatorContext = createContext<TabLockCoordinator | null>(null);
const TabScopeContext = createContext<TabKey | null>(null);

const noopSubscribe = (): (() => void) => () => undefined;

/** 任何写操作后 bump 一次，各页面据此重新读取数据；手动刷新不走 bump。 */
export function RefreshProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const [coordinator] = useState(createTabLockCoordinator);
  const bump = useCallback(() => {
    setVersion((current) => current + 1);
  }, []);

  const value = useMemo(() => ({ version, bump }), [version, bump]);

  return (
    <RefreshContext.Provider value={value}>
      <CoordinatorContext.Provider value={coordinator}>{children}</CoordinatorContext.Provider>
    </RefreshContext.Provider>
  );
}

export function useRefresh(): RefreshValue {
  return useContext(RefreshContext);
}

/** 给每个保活页签提供所属 tab：页面据此登记读锁与刷新处理器，不通过 props 传事件。 */
export function TabScope({ tab, children }: { tab: TabKey; children: ReactNode }) {
  return <TabScopeContext.Provider value={tab}>{children}</TabScopeContext.Provider>;
}

/** 自动读取与写后重读统一经本页读锁；锁已占用返回 skipped，不发起第二轮读取。 */
export function useTabRead(): (read: () => Promise<unknown>) => Promise<ReadOutcome> {
  const coordinator = useContext(CoordinatorContext);
  const tab = useContext(TabScopeContext);
  return useCallback(
    (read: () => Promise<unknown>): Promise<ReadOutcome> => {
      if (coordinator === null || tab === null) {
        return Promise.resolve<ReadOutcome>('skipped');
      }
      return coordinator.runRead(tab, read);
    },
    [coordinator, tab],
  );
}

/** 参数变更等必须落地最新值的读取：锁已占用时登记为最新待补读，本轮结束后自动补跑。 */
export function useTabLatestRead(): (read: () => Promise<unknown>) => Promise<ReadOutcome> {
  const coordinator = useContext(CoordinatorContext);
  const tab = useContext(TabScopeContext);
  return useCallback(
    (read: () => Promise<unknown>): Promise<ReadOutcome> => {
      if (coordinator === null || tab === null) {
        return Promise.resolve<ReadOutcome>('skipped');
      }
      return coordinator.runLatest(tab, read);
    },
    [coordinator, tab],
  );
}

/**
 * 登记当前页签的刷新处理器（始终调用最新闭包）。
 * 处理器内部不要再调用 useTabRead / 外壳刷新，否则外层已持锁会把自己跳过。
 */
export function useRegisterRefresh(handler: RefreshHandler): void {
  const coordinator = useContext(CoordinatorContext);
  const tab = useContext(TabScopeContext);
  const latest = useRef(handler);
  latest.current = handler;

  useEffect(() => {
    if (coordinator === null || tab === null) {
      return;
    }
    coordinator.registerHandler(tab, () => latest.current());
    return () => coordinator.registerHandler(tab, null);
  }, [coordinator, tab]);
}

/** 外壳刷新按钮用：读取指定页签的忙碌状态并触发该页签最新登记的刷新处理器。 */
export function useRefreshButton(tab: TabKey): { busy: boolean; refresh: () => void } {
  const coordinator = useContext(CoordinatorContext);
  const busy = useSyncExternalStore(
    coordinator?.subscribe ?? noopSubscribe,
    () => coordinator?.isBusy(tab) ?? false,
    () => false,
  );
  const refresh = useCallback(() => {
    if (coordinator === null) {
      return;
    }
    void coordinator.requestRefresh(tab);
  }, [coordinator, tab]);
  return { busy, refresh };
}
