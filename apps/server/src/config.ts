import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = process.env.ELASTIC_REMINDER_DATA_DIR ?? join(homedir(), '.elastic-reminder');

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 8787),
  token: process.env.ELASTIC_REMINDER_TOKEN ?? null,
  /** FR-111：外部 AI 用的独立 token，可写范围比本机 token 窄得多。 */
  externalToken: process.env.ELASTIC_REMINDER_EXTERNAL_TOKEN ?? null,
  /** FR-50～FR-53：节点提醒走 Bark；没配 key 就只记日志。 */
  bark: {
    server: process.env.BARK_SERVER ?? 'https://api.day.app',
    key: process.env.BARK_KEY ?? process.env.ELASTIC_REMINDER_BARK_KEY ?? null,
  },
  /** FR-100：默认关闭；开启后抽成今日项会往 Mac 提醒事项推一条。 */
  systemReminders: process.env.ELASTIC_REMINDER_SYSTEM_REMINDERS === '1',
  dataDir,
  /** 运维面板改的就是这个文件；容器里由 compose 挂进来。 */
  envFile: process.env.ELASTIC_REMINDER_ENV_FILE ?? '/app/.env',
  dbPath: process.env.ELASTIC_REMINDER_DB ?? join(dataDir, 'elastic-reminder.db'),
  /** 容器/内网部署：显式放弃「只监听回环」的保护，靠 Tailscale 或前置代理挡外网。 */
  allowPublic: process.env.ELASTIC_REMINDER_ALLOW_PUBLIC === '1',
  /** 固定项到点提醒里的确认链接用这个前缀；默认按监听地址拼。 */
  publicUrl:
    process.env.ELASTIC_REMINDER_PUBLIC_URL ?? `http://${process.env.HOST ?? '127.0.0.1'}:${Number(process.env.PORT ?? 8787)}`,
  /** 确认链接签名密钥；留空用数据目录里的 ack-secret 文件。 */
  ackSecret: process.env.ELASTIC_REMINDER_ACK_SECRET ?? null,
  /** 静态前端目录；Docker 镜像里由服务端直接托管 apps/web/dist。 */
  webDist:
    process.env.ELASTIC_REMINDER_WEB_DIST ??
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist'),
  deepseek: {
    // 空字符串等于没配：.env 里写了 DEEPSEEK_API_KEY= 但没填值时不能当成已配置。
    apiKey: (process.env.DEEPSEEK_API_KEY ?? '').trim() === '' ? null : (process.env.DEEPSEEK_API_KEY ?? '').trim(),
    model: process.env.DEEPSEEK_MODEL ?? 'deepseek-flash',
    baseURL: process.env.DEEPSEEK_BASE_URL ?? null,
  },
};

/** 接口没有任何鉴权，对外监听等于把任务库开放给同网段设备。 */
export function assertSafeExposure(host: string, token: string | null, allowPublic = false): void {
  if (LOOPBACK_HOSTS.has(host) || token !== null || allowPublic) {
    return;
  }
  throw new Error(
    `监听 ${host} 会把接口暴露到网络上，请设置 ELASTIC_REMINDER_TOKEN 或把 HOST 改回 127.0.0.1`,
  );
}
