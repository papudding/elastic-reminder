export interface Notification {
  title: string;
  body: string;
  /** 触发节点，如 09:00 / 22:00；非节点通知留空。 */
  node: string | null;
  /** 点通知要打开的地址；固定项到点提醒用它做「一键确认开始」。 */
  url?: string | null;
}

/** P1：回顾节点用轻通知触达，可关闭、可调密度（NFR-05）。 */
export interface Notifier {
  notify(notification: Notification): Promise<void>;
}
