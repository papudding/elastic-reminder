import { createApp } from './app.js';
import { config } from './config.js';
import { createContainer } from './container.js';

const container = createContainer(config.dbPath);
const app = createApp(container);

app.listen(config.port, () => {
  console.log(`elastic-reminder server 已启动：http://localhost:${config.port}`);
  console.log(`数据库：${config.dbPath}`);
});
