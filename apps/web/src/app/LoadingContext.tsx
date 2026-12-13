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
const SHOW_DELAY_MS = 0;

export function LoadingProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | null>(null);
  const anchor = useRef<HTMLElement | null>(null);

  const clear = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => () => clear(), [clear]);

  // 记住这次操作是从哪个按钮发起的，转圈就画在那个按钮里。
  useEffect(() => {
    const onDown = (event: PointerEvent): void => {
      const target = event.target as HTMLElement | null;
      anchor.current = target?.closest('button') ?? null;
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);



  const run = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      // 同步给按钮加类：等 React 渲染再更新会晚一拍，看起来像“结束后才转圈”。
      // 记住这一个元素，结束时从它身上移除；期间 anchor 可能已被下一次触摸改写。
      const instant = anchor.current;
      instant?.classList.add('btn-busy');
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
            instant?.classList.remove('btn-busy');
            // 兜底：并发/被复用的节点上不留下转圈态，否则下一条会一直显示忙。
            document.querySelectorAll('.btn-busy').forEach((node) => node.classList.remove('btn-busy'));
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
