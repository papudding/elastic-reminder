import { useEffect, useRef } from 'react';

/**
 * 聊天里改过数据后，页面要重新读一遍。
 * 用 window 事件当总线：AppShell 不直接认识每个页面。
 */
export function useRefreshOnChat(onRefresh: () => void): void {
  const latest = useRef(onRefresh);
  latest.current = onRefresh;

  useEffect(() => {
    const handler = (): void => {
      latest.current();
    };
    window.addEventListener('elastic:refresh', handler);
    return () => window.removeEventListener('elastic:refresh', handler);
  }, []);
}
