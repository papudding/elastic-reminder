import { homedir } from 'node:os';
import { join } from 'node:path';

const dataDir = process.env.ELASTIC_REMINDER_DATA_DIR ?? join(homedir(), '.elastic-reminder');

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 8787),
  token: process.env.ELASTIC_REMINDER_TOKEN ?? null,
  /** FR-111：外部 AI 用的独立 token，可写范围比本机 token 窄得多。 */
  externalToken: process.env.ELASTIC_REMINDER_EXTERNAL_TOKEN ?? null,
  /** FR-100：默认关闭；开启后抽成今日项会往 Mac 提醒事项推一条。 */
  systemReminders: process.env.ELASTIC_REMINDER_SYSTEM_REMINDERS === '1',
  dataDir,
  dbPath: process.env.ELASTIC_REMINDER_DB ?? join(dataDir, 'elastic-reminder.db'),
  deepseek: {
    apiKey: process.env.DEEPSEEK_API_KEY ?? null,
    model: process.env.DEEPSEEK_MODEL ?? 'deepseek-flash',
    baseURL: process.env.DEEPSEEK_BASE_URL ?? null,
  },
};

/** 接口没有任何鉴权，对外监听等于把任务库开放给同网段设备。 */
export function assertSafeExposure(host: string, token: string | null): void {
  if (LOOPBACK_HOSTS.has(host) || token !== null) {
    return;
  }
  throw new Error(
    `监听 ${host} 会把接口暴露到网络上，请设置 ELASTIC_REMINDER_TOKEN 或把 HOST 改回 127.0.0.1`,
  );
}
