import { request } from 'node:http';

const SOCKET_PATH = process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';

export interface DockerCall {
  status: number;
  body: Buffer;
}

/** 走 unix socket 调 Docker Engine API；没挂 socket 时直接抛错，由上层降级。 */
export function dockerCall(path: string, method: 'GET' | 'POST' = 'GET', timeoutMs = 3000): Promise<DockerCall> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: SOCKET_PATH, path, method, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(new Error('docker socket 超时')));
    req.on('error', reject);
    req.end();
  });
}

export async function dockerAvailable(): Promise<boolean> {
  try {
    const { status } = await dockerCall('/_ping', 'GET', 1200);
    return status === 200;
  } catch {
    return false;
  }
}

export interface SelfInfo {
  id: string;
  name: string;
  state: string;
  image: string;
  startedAt: string | null;
}

/** 容器里 HOSTNAME 就是容器 id，拿它查自己的状态。 */
export async function selfInfo(): Promise<SelfInfo | null> {
  const id = process.env.HOSTNAME ?? '';
  if (id === '') {
    return null;
  }
  const { status, body } = await dockerCall(`/containers/${id}/json`);
  if (status !== 200) {
    return null;
  }
  const parsed = JSON.parse(body.toString('utf8')) as {
    Id: string;
    Name: string;
    State: { Status: string; StartedAt: string };
    Config: { Image: string };
  };
  return {
    id: parsed.Id.slice(0, 12),
    name: parsed.Name.replace(/^\//, ''),
    state: parsed.State.Status,
    image: parsed.Config.Image,
    startedAt: parsed.State.StartedAt === '' ? null : parsed.State.StartedAt,
  };
}

/** docker logs 的流是多路复用帧：8 字节头 + 内容，逐帧剥掉。 */
function stripFrames(buffer: Buffer): string {
  const parts: string[] = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(offset + 4);
    const start = offset + 8;
    const end = Math.min(start + size, buffer.length);
    parts.push(buffer.subarray(start, end).toString('utf8'));
    offset = end;
  }
  if (parts.length === 0) {
    return buffer.toString('utf8');
  }
  return parts.join('');
}

export async function selfLogs(tail: number): Promise<string[]> {
  const id = process.env.HOSTNAME ?? '';
  if (id === '') {
    throw new Error('拿不到容器 id');
  }
  const { status, body } = await dockerCall(
    `/containers/${id}/logs?stdout=1&stderr=1&timestamps=1&tail=${Math.max(1, Math.min(500, tail))}`,
    'GET',
    5000,
  );
  if (status !== 200) {
    throw new Error(`docker logs 返回 ${status}`);
  }
  return stripFrames(body)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '');
}

/** 重启自己：先回响应，再让容器重启，避免请求半路断掉。 */
export async function restartSelf(delayMs = 700): Promise<void> {
  const id = process.env.HOSTNAME ?? '';
  if (id === '') {
    throw new Error('拿不到容器 id');
  }
  const timer = setTimeout(() => {
    void dockerCall(`/containers/${id}/restart?t=5`, 'POST', 2000).catch(() => undefined);
  }, delayMs);
  timer.unref();
}
