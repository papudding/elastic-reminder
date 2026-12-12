import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { createContainer, type AppContainer } from '../data/container';

const ContainerContext = createContext<AppContainer | null>(null);

/**
 * 数据在服务端，启动时先连上再渲染页面；连不上就明确告诉用户，不让页面装作正常。
 */
export function ContainerProvider({ children }: { children: ReactNode }) {
  const [container, setContainer] = useState<AppContainer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setError(null);
    setContainer(null);
    setAttempt((value) => value + 1);
  }, []);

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
          setError(reason instanceof Error ? reason.message : '连不上服务端');
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (error !== null) {
    return (
      <div className="boot-error">
        <p className="notice notice-error">连不上服务端：{error}</p>
        <p className="muted">数据在服务端，页面关掉后回顾节点由服务端继续跑；服务没起来时先启动它。</p>
        <button type="button" className="btn btn-primary" onClick={retry}>
          重试
        </button>
      </div>
    );
  }
  if (container === null) {
    return <p className="notice">正在连接服务端…</p>;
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
