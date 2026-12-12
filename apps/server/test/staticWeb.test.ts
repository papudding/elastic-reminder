import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

const temps: string[] = [];
let server: Server | null = null;

async function webDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'elastic-web-'));
  temps.push(dir);
  await writeFile(join(dir, 'index.html'), '<!doctype html><title>清单</title>', 'utf8');
  await writeFile(join(dir, 'sw.js'), 'self.addEventListener("install", () => undefined);', 'utf8');
  return dir;
}

async function start(webDist: string): Promise<string> {
  const app = createApp(createContainer(':memory:'), { webDist });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  return `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
}

afterEach(async () => {
  if (server !== null) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server?.close((error) => (error ? reject(error) : resolve()));
    });
    server = null;
  }
});

afterAll(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('服务端托管前端构建产物', () => {
  it('根路径和前端路由都回 index.html，静态文件照常给', async () => {
    const baseUrl = await start(await webDir());

    const root = await fetch(`${baseUrl}/`);
    expect(root.status).toBe(200);
    expect(await root.text()).toContain('清单');

    const spaRoute = await fetch(`${baseUrl}/pool`);
    expect(spaRoute.status).toBe(200);
    expect(await spaRoute.text()).toContain('清单');

    const asset = await fetch(`${baseUrl}/sw.js`);
    expect(asset.status).toBe(200);
    expect(await asset.text()).toContain('install');
  });

  it('接口 404 仍然是 JSON，不被前端路由吞掉', async () => {
    const baseUrl = await start(await webDir());

    const missing = await fetch(`${baseUrl}/api/没有这个接口`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: '接口不存在' });
  });

  it('没有前端产物时不挂静态路由（开发期由 Vite 提供）', async () => {
    const baseUrl = await start(join(tmpdir(), '不存在的目录'));

    const root = await fetch(`${baseUrl}/`);
    expect(root.status).toBe(404);
  });
});
