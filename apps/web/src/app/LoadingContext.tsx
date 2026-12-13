import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

interface LoadingValue {
  busy: boolean;
  /** 包一层：请求进行中显示全局遮罩，结束后自动收起。 */
  run<T>(action: () => Promise<T>): Promise<T>;
}

const LoadingContext = createContext<LoadingValue>({
  busy: false,
  run: (action) => action(),
});

/** 后端请求期间的全局遮罩：点完按钮不会「看起来没反应」。 */
export function LoadingProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    setCount((current) => current + 1);
    try {
      return await action();
    } finally {
      setCount((current) => Math.max(0, current - 1));
    }
  }, []);

  const value = useMemo(() => ({ busy: count > 0, run }), [count, run]);
  return <LoadingContext.Provider value={value}>{children}</LoadingContext.Provider>;
}

export function useLoading(): LoadingValue {
  return useContext(LoadingContext);
}
