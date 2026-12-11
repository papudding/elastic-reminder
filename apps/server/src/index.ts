import { createApp } from './app.js';
import { assertSafeExposure, config } from './config.js';
import { createContainer } from './container.js';

assertSafeExposure(config.host, config.token);

const container = createContainer(config.dbPath);
const app = createApp(container, { token: config.token, externalToken: config.externalToken });

app.listen(config.port, config.host, () => {
  console.log(`elastic-reminder server 已启动：http://${config.host}:${config.port}`);
  console.log(`数据库：${config.dbPath}`);
});
