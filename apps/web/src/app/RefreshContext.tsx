import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface RefreshValue {
  version: number;
  bump: () => void;
}

const RefreshContext = createContext<RefreshValue>({ version: 0, bump: () => undefined });

/** 任何写操作后 bump 一次，各页面据此重新读取数据。 */
export function RefreshProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => {
    setVersion((current) => current + 1);
  }, []);

  return <RefreshContext.Provider value={{ version, bump }}>{children}</RefreshContext.Provider>;
}

export function useRefresh(): RefreshValue {
  return useContext(RefreshContext);
}
