import type { Notification } from '@elastic-reminder/domain';

export interface BarkConfig {
  /** Bark 服务地址，默认 https://api.day.app。 */
  server: string;
  /** 设备 key；为空表示没配 Bark，通知整体不发。 */
  key: string | null;
}

export interface BarkSender {
  readonly configured: boolean;
  /** 最近一次失败的原因；成功或没发过为 null。测试通知会把它回给页面。 */
  readonly lastError: string | null;
  /** 返回是否真的送达；失败只记日志，绝不打断调用方。 */
  send(notification: Notification): Promise<boolean>;
}

export interface BarkDeps {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  logger?: (message: string) => void;
}

function endpoint(server: string): string {
  return `${server.replace(/\/+$/, '')}/push`;
}

/** Bark 的 /push 接口：POST { device_key, title, body, group }，2xx + code 200 视为成功。 */
export function barkRequest(
  server: string,
  key: string,
  notification: Notification,
): { url: string; init: RequestInit } {
  return {
    url: endpoint(server),
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_key: key,
        title: notification.title,
        body: notification.body,
        group: '弹性任务清单',
        ...(notification.url ? { url: notification.url } : {}),
      }),
    },
  };
}

export function createBarkSender(config: BarkConfig, deps: BarkDeps = {}): BarkSender {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 5000;
  const logger = deps.logger ?? ((message: string) => console.warn(message));

  let lastError: string | null = null;

  return {
    configured: config.key !== null && config.key !== '',
    get lastError() {
      return lastError;
    },
    async send(notification) {
      if (config.key === null || config.key === '') {
        return false;
      }
      lastError = null;
      const { url, init } = barkRequest(config.server, config.key, notification);
      try {
        const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
        const payload = (await response.json().catch(() => null)) as { code?: number; message?: string } | null;
        if (!response.ok) {
          lastError =
            payload?.message === undefined
              ? `Bark 返回 HTTP ${String(response.status)}`
              : `Bark 返回 HTTP ${String(response.status)}：${payload.message}`;
          logger(`Bark 推送失败：${String(response.status)} ${payload?.message ?? ''}`);
          return false;
        }
        if (payload !== null && typeof payload.code === 'number' && payload.code !== 200) {
          lastError = `Bark 拒绝：${payload.message ?? `code ${String(payload.code)}`}`;
          logger(`Bark 推送失败：${JSON.stringify(payload)}`);
          return false;
        }
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        lastError = `连不上 Bark：${message}`;
        logger(`Bark 推送失败：${message}`);
        return false;
      }
    },
  };
}
