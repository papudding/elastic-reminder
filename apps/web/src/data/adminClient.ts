export interface AdminEnvItem {
  key: string;
  configured: boolean;
  /** 非密钥给明文，密钥只给末几位。 */
  preview: string;
  secret: boolean;
}

export interface AdminOverview {
  version: string;
  startedAt: string;
  uptimeSeconds: number;
  dbBytes: number;
  counts: { tasks: number; entries: number; done: number };
  env: AdminEnvItem[];
  container: { name: string; state: string; image: string; startedAt: string } | null;
  docker: boolean;
}

export interface AdminLogs {
  available: boolean;
  lines: string[];
}

export interface AdminClient {
  overview(): Promise<AdminOverview>;
  logs(lines?: number): Promise<AdminLogs>;
  saveEnv(patch: Record<string, string>): Promise<{ saved: string[]; restartRequired: boolean }>;
  restart(): Promise<{ ok: boolean; reason?: string }>;
}

const ADVANCED_KEYS = new Set(['ELASTIC_REMINDER_ADMIN_TOKEN']);

const TOKEN_KEY = 'elastic-reminder.admin-token';

export class AdminUnauthorized extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const token = window.localStorage.getItem(TOKEN_KEY) ?? '';
  const res = await fetch(path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token === '' ? {} : { 'x-admin-token': token }),
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    window.localStorage.removeItem(TOKEN_KEY);
    throw new AdminUnauthorized('需要面板口令');
  }
  const text = await res.text();
  const body = text === '' ? null : (JSON.parse(text) as unknown);
  if (!res.ok) {
    const message = (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`;
    throw new Error(message);
  }
  return body as T;
}

export function createAdminClient(base = '/api/admin'): AdminClient {
  return {
    overview: () => call<AdminOverview>(`${base}/overview`),
    logs: (lines = 200) => call<AdminLogs>(`${base}/logs?lines=${lines}`),
    saveEnv: (patch) => call<{ saved: string[]; restartRequired: boolean }>(`${base}/env`, { method: 'PUT', body: JSON.stringify(patch) }),
    restart: () => call<{ ok: boolean; reason?: string }>(`${base}/restart`, { method: 'POST' }),
  };
}

/** 页面只显示这几项，和 server 端 ADMIN_ENV_KEYS 对应。 */
export const ADMIN_KEYS = [
  'BARK_KEY',
  'BARK_SERVER',
  'ELASTIC_REMINDER_PUBLIC_URL',
  'DEEPSEEK_API_KEY',
  'ELASTIC_REMINDER_ADMIN_TOKEN',
] as const;

export function isAdvanced(key: string): boolean {
  return ADVANCED_KEYS.has(key);
}
