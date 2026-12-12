export interface HttpClientOptions {
  /** 默认同源 /api/repos；测试可换成相对地址。 */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string' && body.error !== '') {
      return body.error;
    }
  } catch {
    // 响应体不是 JSON，退回状态码
  }
  return `服务端返回 ${response.status}`;
}

export type HttpRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

/** 存储层现在在服务端：所有读写都走这里，统一禁缓存、统一错误文案。 */
export function createHttpClient(options: HttpClientOptions = {}): HttpRequest {
  const baseUrl = options.baseUrl ?? '/api/repos';
  const doFetch = options.fetchImpl ?? fetch;

  return async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const hasBody = init.body !== undefined;
    const response = await doFetch(`${baseUrl}${path}`, {
      ...init,
      cache: 'no-store',
      headers: hasBody
        ? { 'Content-Type': 'application/json', Accept: 'application/json' }
        : { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new HttpError(response.status, await readError(response));
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  };
}
