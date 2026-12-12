import { readFileSync, renameSync, writeFileSync } from 'node:fs';

/** 面板能改的键：只认这几个，别的行原样保留。 */
export const ADMIN_ENV_KEYS = [
  'BARK_KEY',
  'BARK_SERVER',
  'ELASTIC_REMINDER_PUBLIC_URL',
  'DEEPSEEK_API_KEY',
  'ELASTIC_REMINDER_ADMIN_TOKEN',
] as const;
export type AdminEnvKey = (typeof ADMIN_ENV_KEYS)[number];

const SECRET_KEYS = new Set<string>(['BARK_KEY', 'DEEPSEEK_API_KEY']);

export interface EnvItem {
  key: AdminEnvKey;
  configured: boolean;
  /** 明文键显示原值，密钥只露尾四位，方便确认「填的是哪个」。 */
  preview: string;
  secret: boolean;
}

export function parseEnv(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const index = line.indexOf('=');
    if (index <= 0) {
      continue;
    }
    map.set(line.slice(0, index).trim(), line.slice(index + 1).trim());
  }
  return map;
}

export function readEnv(path: string): Map<string, string> {
  try {
    return parseEnv(readFileSync(path, 'utf8'));
  } catch {
    return new Map();
  }
}

function previewOf(key: string, value: string): string {
  if (value === '') {
    return '';
  }
  if (SECRET_KEYS.has(key)) {
    return value.length <= 4 ? '••••' : `••••${value.slice(-4)}`;
  }
  return value;
}

export function envStatus(path: string): EnvItem[] {
  const current = readEnv(path);
  return ADMIN_ENV_KEYS.map((key) => {
    const value = current.get(key) ?? '';
    return {
      key,
      configured: value !== '',
      preview: previewOf(key, value),
      secret: SECRET_KEYS.has(key),
    };
  });
}

/**
 * 改 .env：保留注释和未知键，只替换/追加指定键。
 * 空字符串表示「清掉这个键」，写成空值行（compose 会当成空）。
 */
export function patchEnv(path: string, patch: Partial<Record<AdminEnvKey, string>>): string[] {
  const entries = Object.entries(patch).filter((entry): entry is [AdminEnvKey, string] => entry[1] !== undefined);
  if (entries.length === 0) {
    return [];
  }

  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    text = '';
  }

  const lines = text === '' ? [] : text.split('\n');
  const handled = new Set<string>();

  const next = lines.map((line) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return line;
    }
    const index = trimmed.indexOf('=');
    const key = index > 0 ? trimmed.slice(0, index).trim() : '';
    const hit = entries.find(([entryKey]) => entryKey === key);
    if (hit === undefined) {
      return line;
    }
    handled.add(hit[0]);
    return `${hit[0]}=${hit[1]}`;
  });

  for (const [key, value] of entries) {
    if (!handled.has(key)) {
      next.push(`${key}=${value}`);
    }
  }

  const body = `${next.filter((line, index, all) => !(line === '' && index === all.length - 1)).join('\n')}\n`;
  const temp = `${path}.tmp`;
  writeFileSync(temp, body, { mode: 0o600 });
  renameSync(temp, path);
  return entries.map(([key]) => key);
}
