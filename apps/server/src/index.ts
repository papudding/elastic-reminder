import { join } from 'node:path';
import { createApp } from './app.js';
import { assertSafeExposure, config } from './config.js';
import { createContainer } from './container.js';
import { createBarkSender } from './reminders/bark.js';
import { createBarkNotifier } from './reminders/notifier.js';
import { createFileReminderStore } from './reminders/reminderStore.js';
import { createFileReviewRunStore } from './review/reviewRunStore.js';
import { createNodeScheduler } from './review/nodeScheduler.js';

assertSafeExposure(config.host, config.token, config.allowPublic);
if (config.allowPublic && config.token === null) {
  console.warn('接口未设 token 且监听非回环地址：只应放在 Tailscale / 反向代理之后。');
}

const bark = createBarkSender(config.bark);
const container = createContainer(config.dbPath, { notifier: createBarkNotifier(bark) });
const reminderStore = createFileReminderStore(join(config.dataDir, 'reminders.json'));
// 回顾节点由服务端跑；页面关着也照常开清单、回收、补抽。
const nodeScheduler = createNodeScheduler({
  container,
  store: createFileReviewRunStore(join(config.dataDir, 'review-runs.json')),
  clock: { now: () => new Date() },
});
const app = createApp(container, {
  token: config.token,
  externalToken: config.externalToken,
  notifications: { store: reminderStore, sender: bark },
  webDist: config.webDist,
});

app.listen(config.port, config.host, () => {
  console.log(`elastic-reminder server 已启动：http://${config.host}:${config.port}`);
  console.log(`数据库：${config.dbPath}`);
  console.log(bark.configured ? 'Bark 提醒：已接通' : 'Bark 提醒：未配置（BARK_KEY），只记日志');
  nodeScheduler.start();
});
