import type { Settings } from '@elastic-reminder/domain';
import { readAiConfig } from './aiConfig';

export interface ReminderStatus {
  configured: boolean;
  syncedAt: string | null;
  reviewNodes: string[];
  notificationsEnabled: boolean;
}

function endpoint(path: string): string {
  const { apiBase } = readAiConfig();
  return `${apiBase}/api/reminders${path}`;
}

function headers(): Record<string, string> {
  const { token } = readAiConfig();
  const result: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== '') {
    result.authorization = `Bearer ${token}`;
  }
  return result;
}

/** 把节点时间同步给服务端；服务端据此在页面关着时也能推 Bark。 */
export async function syncReminderSchedule(settings: Settings): Promise<void> {
  const response = await fetch(endpoint('/schedule'), {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify({
      reviewNodes: settings.reviewNodes,
      notificationsEnabled: settings.notificationsEnabled,
    }),
  });
  if (!response.ok) {
    throw new Error(`同步提醒时间失败：HTTP ${String(response.status)}`);
  }
}

export async function readReminderStatus(): Promise<ReminderStatus> {
  const response = await fetch(endpoint('/status'), { headers: headers() });
  if (!response.ok) {
    throw new Error(`读取提醒状态失败：HTTP ${String(response.status)}`);
  }
  return (await response.json()) as ReminderStatus;
}

/** 发一条测试通知；服务端没配 Bark 时抛错，文案由调用方展示。 */
export async function sendTestReminder(): Promise<void> {
  const response = await fetch(endpoint('/test'), { method: 'POST', headers: headers() });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(typeof body?.error === 'string' ? body.error : `发送失败：HTTP ${String(response.status)}`);
  }
  const body = (await response.json()) as { ok?: unknown };
  if (body.ok !== true) {
    throw new Error('服务端没能把通知送到 Bark，检查 BARK_KEY 与 Bark 服务地址');
  }
}
