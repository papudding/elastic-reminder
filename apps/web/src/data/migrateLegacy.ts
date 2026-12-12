import { ExportService, type ExportBundle, type Task } from '@elastic-reminder/domain';
import { openLocalDatabase } from './indexedDb/database';
import {
  IndexedDbDayContextRepository,
  IndexedDbDayPlanRepository,
  IndexedDbSettingsRepository,
  IndexedDbTaskRepository,
} from './indexedDb/repositories';
import type { HttpRequest } from './httpClient';

const MIGRATION_FLAG = 'elastic-reminder.storage-migrated';
const IMPORT_PATH = '/api/import';

export type MigrationResult = 'skipped' | 'migrated' | 'empty';

function hasLocalStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

/** 用原来的 IndexedDB 仓库导出一份和备份文件同形状的数据。 */
async function readLegacyBundle(): Promise<ExportBundle | null> {
  const db = await openLocalDatabase();
  const [tasks, entries] = await Promise.all([db.getAll('tasks'), db.getAll('todayEntries')]);
  if (tasks.length === 0 && entries.length === 0) {
    return null;
  }
  const exportService = new ExportService({
    tasks: new IndexedDbTaskRepository(db),
    dayPlans: new IndexedDbDayPlanRepository(db),
    settings: new IndexedDbSettingsRepository(db),
    dayContexts: new IndexedDbDayContextRepository(db),
    clock: { now: () => new Date() },
  });
  return exportService.exportAll();
}

/**
 * 一次性迁移：老的浏览器本地数据搬到服务端。
 * 服务端已经有任务就不动它，只打标记，避免覆盖别处写入的数据。
 */
export interface MigrateOptions {
  fetchImpl?: typeof fetch;
}

export async function migrateLegacyData(
  request: HttpRequest,
  options: MigrateOptions = {},
): Promise<MigrationResult> {
  const doFetch = options.fetchImpl ?? fetch;
  if (hasLocalStorage() && localStorage.getItem(MIGRATION_FLAG) === '1') {
    return 'skipped';
  }

  const existing = await request<Task[]>('/tasks');
  if (existing.length > 0) {
    if (hasLocalStorage()) {
      localStorage.setItem(MIGRATION_FLAG, '1');
    }
    return 'skipped';
  }

  const bundle = await readLegacyBundle();
  if (bundle === null) {
    if (hasLocalStorage()) {
      localStorage.setItem(MIGRATION_FLAG, '1');
    }
    return 'empty';
  }

  // 浏览器里同源相对路径够用；Node 环境（测试）要补成绝对地址。
  const importUrl = new URL(IMPORT_PATH, globalThis.location?.origin ?? 'http://localhost').toString();
  const response = await doFetch(importUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bundle),
  });
  if (!response.ok) {
    throw new Error(`迁移到服务端失败：${response.status}`);
  }
  if (hasLocalStorage()) {
    localStorage.setItem(MIGRATION_FLAG, '1');
  }
  return 'migrated';
}
