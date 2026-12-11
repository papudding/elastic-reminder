const CONFIG_KEY = 'elastic-reminder.ai-config';
const LEGACY_BASE_KEY = 'elastic-reminder.api-base';
const LEGACY_TOKEN_KEY = 'elastic-reminder.api-token';

export interface AiConfig {
  /** 留空表示与页面同源。 */
  apiBase: string;
  token: string;
  /** 页面填的 DeepSeek key：只存在本机浏览器，随请求发给服务端用于调模型。 */
  deepseekKey: string;
}

const EMPTY: AiConfig = { apiBase: '', token: '', deepseekKey: '' };

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function normalizeBase(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function readAiConfig(): AiConfig {
  const store = storage();
  if (store === null) {
    return EMPTY;
  }
  const raw = store.getItem(CONFIG_KEY);
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw) as Partial<AiConfig>;
      return {
        apiBase: normalizeBase(parsed.apiBase ?? ''),
        token: (parsed.token ?? '').trim(),
        deepseekKey: (parsed.deepseekKey ?? '').trim(),
      };
    } catch {
      return EMPTY;
    }
  }
  return {
    apiBase: normalizeBase(store.getItem(LEGACY_BASE_KEY) ?? ''),
    token: (store.getItem(LEGACY_TOKEN_KEY) ?? '').trim(),
    deepseekKey: '',
  };
}

export function writeAiConfig(patch: Partial<AiConfig>): void {
  const store = storage();
  if (store === null) {
    return;
  }
  const next: AiConfig = { ...readAiConfig(), ...patch };
  store.setItem(
    CONFIG_KEY,
    JSON.stringify({
      apiBase: normalizeBase(next.apiBase),
      token: next.token.trim(),
      deepseekKey: next.deepseekKey.trim(),
    }),
  );
  store.removeItem(LEGACY_BASE_KEY);
  store.removeItem(LEGACY_TOKEN_KEY);
}

/** key 会随请求发出去；走非本机 http 时提醒用户是明文传输。 */
export function isInsecureRemote(apiBase: string): boolean {
  if (apiBase === '') {
    return false;
  }
  let url: URL;
  try {
    url = new URL(apiBase);
  } catch {
    return false;
  }
  if (url.protocol === 'https:') {
    return false;
  }
  return !['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
}
