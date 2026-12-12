import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdminService } from '../src/admin/adminService.js';
import { envStatus, patchEnv, parseEnv } from '../src/admin/envFile.js';
import { createApp } from '../src/app.js';
import { createContainer } from '../src/container.js';

let dir: string;
let envFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'admin-'));
  envFile = join(dir, '.env');
  writeFileSync(envFile, '# 注释保留\nBARK_SERVER=http://old\nUNKNOWN=keep\nBARK_KEY=abc12345\n');
});

describe('.env 读写', () => {
  it('解析时跳过注释和空行', () => {
    const map = parseEnv('# a\n\nB=2\nA=1\n');
    expect(map.get('A')).toBe('1');
    expect(map.get('B')).toBe('2');
    expect(map.size).toBe(2);
  });

  it('改已有键只换那一行，注释和未知键原样留着', () => {
    patchEnv(envFile, { BARK_SERVER: 'http://new' });
    const text = readFileSync(envFile, 'utf8');
    expect(text).toContain('# 注释保留');
    expect(text).toContain('UNKNOWN=keep');
    expect(text).toContain('BARK_SERVER=http://new');
    expect(text).not.toContain('http://old');
  });

  it('新键追加到末尾，空字符串表示清空', () => {
    patchEnv(envFile, { ELASTIC_REMINDER_PUBLIC_URL: 'http://x:8790' });
    patchEnv(envFile, { BARK_KEY: '' });
    const map = parseEnv(readFileSync(envFile, 'utf8'));
    expect(map.get('ELASTIC_REMINDER_PUBLIC_URL')).toBe('http://x:8790');
    expect(map.get('BARK_KEY')).toBe('');
  });

  it('文件权限收紧到 600', () => {
    patchEnv(envFile, { BARK_KEY: 'zzz' });
    const mode = statSync(envFile).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('状态里密钥只露尾四位', () => {
    const items = envStatus(envFile);
    const bark = items.find((item) => item.key === 'BARK_KEY');
    const server = items.find((item) => item.key === 'BARK_SERVER');
    expect(bark?.preview).toBe('••••2345');
    expect(bark?.secret).toBe(true);
    expect(server?.preview).toBe('http://old');
    expect(server?.secret).toBe(false);
  });
});

describe('AdminService', () => {
  it('概览带版本、运行时长和库里的条数', async () => {
    const container = createContainer(':memory:');
    await container.services.taskPool.createTask({ title: '一条任务', kind: 'flexible', weight: 'medium', tags: [] });
    const admin = new AdminService({
      db: container.db,
      dbPath: ':memory:',
      envFile,
      startedAt: new Date(Date.now() - 65_000),
    });
    const overview = await admin.overview();
    expect(overview.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(overview.uptimeSeconds).toBeGreaterThanOrEqual(60);
    expect(overview.counts.tasks).toBe(1);
    expect(overview.env).toHaveLength(5);
    expect(overview.docker).toBe(false);
    expect(overview.container).toBeNull();
  });

  it('没挂 docker socket 时日志不可用、重启明确拒绝', async () => {
    const container = createContainer(':memory:');
    const admin = new AdminService({ db: container.db, dbPath: ':memory:', envFile, startedAt: new Date() });
    expect(await admin.logs(50)).toEqual({ available: false, lines: [] });
    const restart = await admin.restart();
    expect(restart.ok).toBe(false);
    expect(restart.reason).toContain('docker socket');
  });
});

describe('运维路由', () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    const app = createApp(createContainer(':memory:'));
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it('GET /api/admin/overview 返回结构', async () => {
    const response = await fetch(`${baseUrl}/api/admin/overview`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { counts: { tasks: number }; env: unknown[] };
    expect(body.counts.tasks).toBe(0);
    expect(Array.isArray(body.env)).toBe(true);
  });

  it('没 socket 时 POST /api/admin/restart 回 501 并说明原因', async () => {
    const response = await fetch(`${baseUrl}/api/admin/restart`, { method: 'POST' });
    expect(response.status).toBe(501);
    const body = (await response.json()) as { ok: boolean; reason: string };
    expect(body.ok).toBe(false);
    expect(body.reason).toContain('docker socket');
  });

  it('PUT /api/admin/env 只收白名单键', async () => {
    const response = await fetch(`${baseUrl}/api/admin/env`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ NOPE: 'x' }),
    });
    expect(response.status).toBe(400);
  });
});
