const API_BASE_KEY = 'elastic-reminder.api-base';
const TOKEN_KEY = 'elastic-reminder.api-token';

export interface AiConfig {
  /** 留空表示与页面同源。 */
  apiBase: string;
  token: string;
}

function read(key: string): string {
  try {
    return typeof localStorage === 'undefined' ? '' : (localStorage.getItem(key) ?? '');
  } catch {
    return '';
  }
}

function normalizeBase(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function readAiConfig(): AiConfig {
  return { apiBase: normalizeBase(read(API_BASE_KEY)), token: read(TOKEN_KEY).trim() };
}

export function writeAiConfig(patch: Partial<AiConfig>): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  if (patch.apiBase !== undefined) {
    localStorage.setItem(API_BASE_KEY, normalizeBase(patch.apiBase));
  }
  if (patch.token !== undefined) {
    localStorage.setItem(TOKEN_KEY, patch.token.trim());
  }
}
