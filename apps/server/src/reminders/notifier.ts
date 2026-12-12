import type { Notifier } from '@elastic-reminder/domain';
import type { BarkSender } from './bark.js';

/** 节点轻通知统一走 Bark：服务端定时器发，页面自己的 runNode 不再重复弹浏览器通知。 */
export function createBarkNotifier(sender: BarkSender): Notifier {
  return {
    notify: async (notification) => {
      await sender.send(notification);
    },
  };
}
