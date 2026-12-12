import { afterEach, describe, expect, it } from 'vitest';
import { isInsecureRemote, readAiConfig, writeAiConfig } from '../src/app/aiConfig';

const KEY = 'elastic-reminder.ai-config';

function stubStorage(initial: Record<string, string> = {}): void {
  const store = new Map(Object.entries(initial));
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => void store.set(name, value),
      removeItem: (name: string) => void store.delete(name),
    },
  });
}

const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

afterEach(() => {
  if (saved === undefined) {
    delete (globalThis as Record<string, unknown>).localStorage;
  } else {
    Object.defineProperty(globalThis, 'localStorage', saved);
  }
});

describe('aiConfig', () => {
  it('没有 localStorage 时给出空默认值', () => {
    delete (globalThis as Record<string, unknown>).localStorage;

    expect(readAiConfig()).toEqual({ apiBase: '', token: '' });
  });

  it('写入后可读回，接口地址去掉尾部斜杠', () => {
    stubStorage();

    writeAiConfig({ apiBase: 'http://192.0.2.10:8787/', token: ' t-1 ' });

    expect(readAiConfig()).toEqual({ apiBase: 'http://192.0.2.10:8787', token: 't-1' });
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it('只写一项时不影响其他项', () => {
    stubStorage({ [KEY]: JSON.stringify({ apiBase: 'http://x:1', token: 't', deepseekKey: 'k' }) });

    writeAiConfig({ token: 't2' });

    expect(readAiConfig()).toEqual({ apiBase: 'http://x:1', token: 't2' });
  });

  it('旧的分开的键还能读出来', () => {
    stubStorage({ 'elastic-reminder.api-base': 'http://legacy:1', 'elastic-reminder.api-token': 'lt' });

    expect(readAiConfig()).toEqual({ apiBase: 'http://legacy:1', token: 'lt' });
  });

  it('存坏数据时回落到默认值', () => {
    stubStorage({ [KEY]: 'not-json' });

    expect(readAiConfig()).toEqual({ apiBase: '', token: '' });
  });

  it('旧配置里的 deepseekKey 不再读出来', () => {
    stubStorage({ [KEY]: JSON.stringify({ apiBase: '', token: 't', deepseekKey: 'sk-old' }) });

    expect(readAiConfig()).toEqual({ apiBase: '', token: 't' });
  });
});

describe('isInsecureRemote', () => {
  it('本机地址不算不安全', () => {
    expect(isInsecureRemote('')).toBe(false);
    expect(isInsecureRemote('http://localhost:8787')).toBe(false);
    expect(isInsecureRemote('http://127.0.0.1:8787')).toBe(false);
  });

  it('局域网或公网走 http 时算不安全', () => {
    expect(isInsecureRemote('http://192.0.2.10:8787')).toBe(true);
    expect(isInsecureRemote('http://example.com')).toBe(true);
  });

  it('https 不算不安全', () => {
    expect(isInsecureRemote('https://192.0.2.10:8787')).toBe(false);
  });
});
