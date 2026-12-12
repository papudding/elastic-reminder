import { readFileSync, statSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { dockerAvailable, restartSelf, selfInfo, selfLogs, type SelfInfo } from './docker.js';
import { envStatus, patchEnv, type AdminEnvKey, type EnvItem } from './envFile.js';

export interface AdminOverview {
  version: string;
  startedAt: string;
  uptimeSeconds: number;
  dbBytes: number;
  counts: { tasks: number; entries: number; done: number };
  env: EnvItem[];
  container: SelfInfo | null;
  docker: boolean;
}

export interface AdminDeps {
  db: DatabaseSync;
  dbPath: string;
  envFile: string;
  startedAt: Date;
  now?: () => Date;
}

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export class AdminService {
  private readonly now: () => Date;

  constructor(private readonly deps: AdminDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  private count(table: string): number {
    try {
      const row = this.deps.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number } | undefined;
      return row?.n ?? 0;
    } catch {
      return 0;
    }
  }

  async overview(): Promise<AdminOverview> {
    const docker = await dockerAvailable();
    let container: SelfInfo | null = null;
    if (docker) {
      container = await selfInfo().catch(() => null);
    }
    let dbBytes = 0;
    try {
      dbBytes = statSync(this.deps.dbPath).size;
    } catch {
      dbBytes = 0;
    }
    return {
      version: readVersion(),
      startedAt: this.deps.startedAt.toISOString(),
      uptimeSeconds: Math.max(0, Math.round((this.now().getTime() - this.deps.startedAt.getTime()) / 1000)),
      dbBytes,
      counts: {
        tasks: this.count('tasks'),
        entries: this.count('today_entries'),
        done: this.count('today_entries WHERE completed_at IS NOT NULL'),
      },
      env: envStatus(this.deps.envFile),
      container,
      docker,
    };
  }

  async logs(lines: number): Promise<{ available: boolean; lines: string[] }> {
    if (!(await dockerAvailable())) {
      return { available: false, lines: [] };
    }
    return { available: true, lines: await selfLogs(lines) };
  }

  env(): EnvItem[] {
    return envStatus(this.deps.envFile);
  }

  saveEnv(patch: Partial<Record<AdminEnvKey, string>>): { saved: string[]; restartRequired: boolean } {
    const saved = patchEnv(this.deps.envFile, patch);
    return { saved, restartRequired: saved.length > 0 };
  }

  async restart(): Promise<{ ok: boolean; reason?: string }> {
    if (!(await dockerAvailable())) {
      return { ok: false, reason: '容器里没挂 docker socket，重启需要在宿主机执行' };
    }
    await restartSelf();
    return { ok: true };
  }
}
