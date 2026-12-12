import type { Notifier } from '@elastic-reminder/domain';

/**
 * 节点提醒统一由服务端按节点推 Bark（页面关着也能收到），
 * 页面自己的 runNode 不再弹浏览器通知，避免同一条提醒响两次。
 */
export function createSilentNotifier(): Notifier {
  return {
    notify: async () => undefined,
  };
}
