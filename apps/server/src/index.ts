import { join } from 'node:path';
import { createApp } from './app.js';
import { assertSafeExposure, config } from './config.js';
import { createContainer } from './container.js';
import { createBarkSender } from './reminders/bark.js';
import { createBarkNotifier } from './reminders/notifier.js';
import { createFileReminderStore } from './reminders/reminderStore.js';
import { createFileReviewRunStore } from './review/reviewRunStore.js';
import { createNodeScheduler } from './review/nodeScheduler.js';
import { createAckScheduler } from './ack/scheduler.js';
import { createBusyScheduler } from './reminders/busyScheduler.js';
import { createTaskStartScheduler } from './reminders/taskStartScheduler.js';
import { createOverdueScheduler } from './overdue/overdueScheduler.js';
import { createDueNoticeScheduler } from './due/dueNoticeScheduler.js';
import { createDueDigestScheduler } from './due/dueDigestScheduler.js';
import { resolveAckSecret } from './ack/secret.js';

assertSafeExposure(config.host, config.token, config.allowPublic);
if (config.allowPublic && config.token === null) {
  console.warn('接口未设 token 且监听非回环地址：只应放在 Tailscale / 反向代理之后。');
}

const bark = createBarkSender(config.bark);
const container = createContainer(config.dbPath, { notifier: createBarkNotifier(bark) });
// 父进度是子任务的派生值；启动时把历史上拆/删子任务漏算的行校正回来。
// 校正失败不挡住启动：下次启动还会再试，页面照常可用。
try {
  const repaired = await container.services.taskPool.reconcileSubtaskProgress();
  if (repaired > 0) {
    console.log(`父任务进度已按子任务校正：${repaired} 条`);
  }
} catch (error) {
  console.warn('父任务进度校正失败，按原数据启动：', error);
}
const reminderStore = createFileReminderStore(join(config.dataDir, 'reminders.json'));
// 回顾节点由服务端跑；页面关着也照常开清单、回收、补抽。
const nodeScheduler = createNodeScheduler({
  container,
  store: createFileReviewRunStore(join(config.dataDir, 'review-runs.json')),
  clock: { now: () => new Date() },
});
// 固定项到点提醒：到点推一条带「确认开始」链接的 Bark，5 次没确认算这轮没开始。
const ackSecret = resolveAckSecret(config.dataDir, config.ackSecret);
const ackScheduler = createAckScheduler({
  store: container.acks,
  routines: container.services.routines,
  tasks: container.repositories.tasks,
  sender: bark,
  clock: { now: () => new Date() },
  secret: ackSecret,
  publicUrl: config.publicUrl,
});

// 日程提醒：忙碌时段按自身提前量推一条，不确认、不重试。
// 逾期结算：按约定在 24:00 给过了约期的任务计一次数（幂等）。
const overdueScheduler = createOverdueScheduler({
  container,
  clock: { now: () => new Date() },
});

const busyScheduler = createBusyScheduler({
  dayContexts: container.repositories.dayContexts,
  sender: bark,
  clock: { now: () => new Date() },
});

// 弹性任务开始前提醒：按今日条目实际排的时段提前 N 分钟推一条；固定项仍走到点确认提醒。
const taskStartScheduler = createTaskStartScheduler({
  today: container.services.today,
  settings: container.repositories.settings,
  sender: bark,
  clock: { now: () => new Date() },
  publicUrl: config.publicUrl,
});

const app = createApp(container, {
  token: config.token,
  externalToken: config.externalToken,
  notifications: { store: reminderStore, sender: bark },
  webDist: config.webDist,
  ack: { store: container.acks, secret: ackSecret, publicUrl: config.publicUrl },
});

app.listen(config.port, config.host, () => {
  console.log(`elastic-reminder server 已启动：http://${config.host}:${config.port}`);
  console.log(`数据库：${config.dbPath}`);
  console.log(bark.configured ? 'Bark 提醒：已接通' : 'Bark 提醒：未配置（BARK_KEY），只记日志');
  nodeScheduler.start();
overdueScheduler.start();
  // 约期提前 2 天提醒，晚上 20:00 推。
  createDueNoticeScheduler({
    tasks: container.services.taskPool,
    db: container.db,
    sender: bark,
    clock: { now: () => new Date() },
  }).start();
  // 截止日次日的晨报：早上 08:00 推「昨天有 N 条没做完」，同一天只推一次。
  createDueDigestScheduler({
    tasks: container.services.taskPool,
    db: container.db,
    sender: bark,
    clock: { now: () => new Date() },
  }).start();
  ackScheduler.start();
  busyScheduler.start();
  taskStartScheduler.start();
});
