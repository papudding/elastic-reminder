import { describe, expect, it } from 'vitest';
import { barkRequest, createBarkSender } from '../src/reminders/bark.js';

const NOTE = { title: '弹性任务清单', body: '该抽了', node: '09:00' as const };

function fakeFetch(response: Response | (() => Promise<Response>)): {
  calls: { url: string; body: unknown }[];
  fetch: typeof fetch;
} {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) });
    return typeof response === 'function' ? response() : response;
  }) as unknown as typeof fetch;
  return { calls, fetch: fetchImpl };
}

describe('Bark 推送', () => {
  it('请求打到 /push，带设备 key、标题、正文和分组', () => {
    const { url, init } = barkRequest('https://bark.example.com:8892/', 'k1', NOTE);
    expect(url).toBe('https://bark.example.com:8892/push');
    expect(JSON.parse(String(init.body))).toEqual({
      device_key: 'k1',
      title: '弹性任务清单',
      body: '该抽了',
      group: '弹性任务清单',
    });
  });

  it('code 200 视为送达', async () => {
    const { calls, fetch } = fakeFetch(Response.json({ code: 200, message: 'success' }));
    const sender = createBarkSender({ server: 'https://api.day.app', key: 'k1' }, { fetchImpl: fetch });
    await expect(sender.send(NOTE)).resolves.toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('业务失败返回 false，不抛错，并留下原因', async () => {
    const { fetch } = fakeFetch(Response.json({ code: 400, message: 'bad key' }, { status: 400 }));
    const sender = createBarkSender({ server: 'https://api.day.app', key: 'k1' }, { fetchImpl: fetch });
    await expect(sender.send(NOTE)).resolves.toBe(false);
    expect(sender.lastError).toBe('Bark 返回 HTTP 400：bad key');
  });

  it('网络异常返回 false，不抛错', async () => {
    const sender = createBarkSender(
      { server: 'https://api.day.app', key: 'k1' },
      {
        fetchImpl: (async () => {
          throw new Error('ECONNREFUSED');
        }) as unknown as typeof fetch,
        logger: () => undefined,
      },
    );
    await expect(sender.send(NOTE)).resolves.toBe(false);
  });

  it('没配 key 时不发请求', async () => {
    const { calls, fetch } = fakeFetch(Response.json({ code: 200 }));
    const sender = createBarkSender({ server: 'https://api.day.app', key: null }, { fetchImpl: fetch });
    expect(sender.configured).toBe(false);
    await expect(sender.send(NOTE)).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });
});
