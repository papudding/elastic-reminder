import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface LoadingValue {
  busy: boolean;
  /** 包一层：请求进行中显示全局遮罩，结束后自动收起。 */
  run<T>(action: () => Promise<T>): Promise<T>;
}

const LoadingContext = createContext<LoadingValue>({
  busy: false,
  run: (action) => action(),
});

/** 快请求不弹遮罩：250ms 内的往返直接静默，避免一闪而过、连点闪两次。 */
const SHOW_DELAY_MS = 250;

export function LoadingProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => () => clear(), [clear]);

  const run = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      setCount((current) => {
        if (current === 0) {
          clear();
          timer.current = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS);
        }
        return current + 1;
      });
      try {
        return await action();
      } finally {
        setCount((current) => {
          const next = Math.max(0, current - 1);
          if (next === 0) {
            clear();
            setVisible(false);
          }
          return next;
        });
      }
    },
    [clear],
  );

  const value = useMemo(() => ({ busy: visible && count > 0, run }), [count, visible, run]);
  return <LoadingContext.Provider value={value}>{children}</LoadingContext.Provider>;
}

export function useLoading(): LoadingValue {
  return useContext(LoadingContext);
}
