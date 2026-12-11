import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createContainer, type AppContainer } from '../data/container';

const ContainerContext = createContext<AppContainer | null>(null);

export function ContainerProvider({ children }: { children: ReactNode }) {
  const [container, setContainer] = useState<AppContainer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    createContainer().then(
      (created) => {
        if (!cancelled) {
          setContainer(created);
        }
      },
      (reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : '打开本地数据失败');
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (error !== null) {
    return <p className="notice notice-error">打开本地数据失败：{error}</p>;
  }
  if (container === null) {
    return <p className="notice">正在打开本地数据…</p>;
  }
  return <ContainerContext.Provider value={container}>{children}</ContainerContext.Provider>;
}

export function useContainer(): AppContainer {
  const container = useContext(ContainerContext);
  if (container === null) {
    throw new Error('容器尚未就绪');
  }
  return container;
}
