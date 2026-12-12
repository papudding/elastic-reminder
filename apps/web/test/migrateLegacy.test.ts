import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@elastic-reminder/domain';
import { migrateLegacyData } from '../src/data/migrateLegacy';
import { openLocalDatabase } from '../src/data/indexedDb/database';
import { IndexedDbTaskRepository } from '../src/data/indexedDb/repositories';
import { createHttpClient } from '../src/data/httpClient';

const FLAG = 'elastic-reminder.storage-migrated';

function legacyTask(id: string): Task {
  return {
    id,
    parentId: null,
    title: '老数据任务',
    note: '',
    kind: 'flexible',
    tags: [],
    weight: 'light',
    progress: 0,
    status: 'pool',
    cycle: null,
    cycleWeekday: null,
    estimatedMinutes: null,
    fixedTime: null,
    order: 0,
    lastTouchedAt: '2026-01-01T00:00:00.000Z',
    lastRejectedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
  };
}

beforeEach(() => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
});

describe('老数据一次性搬到服务端', () => {
  it('服务端空库时把浏览器数据导过去并打标记', async () => {
    const db = await openLocalDatabase();
    await new IndexedDbTaskRepository(db).insert(legacyTask('legacy-1'));

    const posted: unknown[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      if (String(url).includes('/api/import')) {
        posted.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ tasks: 1, dayPlans: 0, dayContexts: 0, settings: false }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;
    const request = createHttpClient({ fetchImpl });

    const result = await migrateLegacyData(request, { fetchImpl });

    expect(result).toBe('migrated');
    const bundle = posted[0] as { tasks: { id: string }[] };
    expect(bundle.tasks.map((task) => task.id)).toContain('legacy-1');
    expect(localStorage.getItem(FLAG)).toBe('1');

    // 标记写过之后不再重复导入。
    expect(await migrateLegacyData(request, { fetchImpl })).toBe('skipped');
    expect(posted).toHaveLength(1);
  });

  it('服务端已有任务就不动，免得覆盖别处写入的数据', async () => {
    const db = await openLocalDatabase();
    await new IndexedDbTaskRepository(db).insert(legacyTask('legacy-2'));

    const importSpy = vi.fn();
    const fetchImpl = (async (url: string) => {
      if (String(url).includes('/api/import')) {
        importSpy();
        return new Response('{}', { status: 200 });
      }
      return new Response(JSON.stringify([{ id: 'server-task' }]), { status: 200 });
    }) as typeof fetch;

    const result = await migrateLegacyData(createHttpClient({ fetchImpl }), { fetchImpl });

    expect(result).toBe('skipped');
    expect(importSpy).not.toHaveBeenCalled();
  });
});
