import type { Notifier } from '@elastic-reminder/domain';

/** 浏览器通知适配：未授权或不支持时静默跳过，授权入口在设置页。 */
export function createBrowserNotifier(): Notifier {
  return {
    notify: async (notification) => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return;
      }
      new Notification(notification.title, { body: notification.body });
    },
  };
}