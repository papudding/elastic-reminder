import { useEffect } from 'react';
import { useContainer } from './ContainerContext';
import { syncReminderSchedule } from './reminders';

/** 打开应用时把节点时间同步给服务端；服务端挂掉或没配就静默跳过。 */
export function useReminderSync(): void {
  const container = useContainer();

  useEffect(() => {
    let cancelled = false;
    void container.settings
      .getSettings()
      .then((settings) => (cancelled ? undefined : syncReminderSchedule(settings)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [container]);
}
