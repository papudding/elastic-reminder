import 'fake-indexeddb/auto';
import type {
  DayPlan,
  Settings,
  Task,
  TaskFilter,
  TaskKind,
  TaskStatus,
} from '@elastic-reminder/domain';
import { HttpError, type HttpRequest } from '../src/data/httpClient';
import { openLocalDatabase } from '../src/data/indexedDb/database';
import {
  IndexedDbDayContextRepository,
  IndexedDbDayPlanRepository,
  IndexedDbSettingsRepository,
  IndexedDbTaskRepository,
} from '../src/data/indexedDb/repositories';

export interface FakeServer {
  request: HttpRequest;
  tasks: IndexedDbTaskRepository;
  dayPlans: IndexedDbDayPlanRepository;
  dayContexts: IndexedDbDayContextRepository;
  settings: IndexedDbSettingsRepository;
}

/**
 * 测试用的内存「服务端」：按 /api/repos 的路径语义把请求转给 IndexedDB 仓库。
 * 只覆盖页面会用到的实体读写，行为与 apps/server 的 repos 路由一致。
 */
export async function createFakeServer(): Promise<FakeServer> {
  const db = await openLocalDatabase();
  const tasks = new IndexedDbTaskRepository(db);
  const dayPlans = new IndexedDbDayPlanRepository(db);
  const dayContexts = new IndexedDbDayContextRepository(db);
  const settings = new IndexedDbSettingsRepository(db);

  const request: HttpRequest = async (path, init = {}) => {
    const method = init.method ?? 'GET';
    const [rawPath, query = ''] = path.split('?');
    const params = new URLSearchParams(query);
    const segments = (rawPath ?? '').split('/').filter((segment) => segment.length > 0);
    const body: unknown = init.body === undefined ? undefined : JSON.parse(String(init.body));
    const notFound = (): never => {
      throw new HttpError(404, '不存在');
    };

    if (segments[0] === 'tasks') {
      if (segments.length === 1 && method === 'GET') {
        const ids = params.get('ids');
        if (ids !== null) {
          return (await tasks.listByIds(ids.split(',').filter((id) => id !== ''))) as never;
        }
        const filter: TaskFilter = {};
        const status = params.get('status');
        if (status !== null && status !== '') {
          filter.status = status.split(',') as TaskStatus[];
        }
        const kind = params.get('kind');
        if (kind !== null) {
          filter.kind = kind as TaskKind;
        }
        const tag = params.get('tag');
        if (tag !== null) {
          filter.tag = tag;
        }
        const parentId = params.get('parentId');
        if (parentId !== null) {
          filter.parentId = parentId === 'null' ? null : parentId;
        }
        return (await tasks.list(filter)) as never;
      }
      if (segments.length === 1 && method === 'POST') {
        await tasks.insert(body as Task);
        return body as never;
      }
      if (segments.length === 2 && method === 'GET') {
        return ((await tasks.get(decodeURIComponent(segments[1] ?? ''))) ?? notFound()) as never;
      }
      if (segments.length === 2 && method === 'PUT') {
        await tasks.update(body as Task);
        return body as never;
      }
      if (segments.length === 2 && method === 'DELETE') {
        await tasks.remove(decodeURIComponent(segments[1] ?? ''));
        return undefined as never;
      }
    }

    if (segments[0] === 'day-plans') {
      if (segments.length === 1 && method === 'GET') {
        return (await dayPlans.listRange(
          params.get('from') ?? '0000-01-01',
          params.get('to') ?? '9999-12-31',
        )) as never;
      }
      if (segments.length === 2 && method === 'GET') {
        return (await dayPlans.get(decodeURIComponent(segments[1] ?? ''))) as never;
      }
      if (segments.length === 2 && method === 'PUT') {
        await dayPlans.save(body as DayPlan);
        return undefined as never;
      }
    }

    if (segments[0] === 'day-contexts') {
      if (segments.length === 1 && method === 'GET') {
        return (await dayContexts.listRange(
          params.get('from') ?? '0000-01-01',
          params.get('to') ?? '9999-12-31',
        )) as never;
      }
      if (segments.length === 2 && method === 'GET') {
        return (await dayContexts.get(decodeURIComponent(segments[1] ?? ''))) as never;
      }
      if (segments.length === 2 && method === 'PUT') {
        await dayContexts.save(body as never);
        return undefined as never;
      }
    }

    if (segments[0] === 'settings') {
      if (method === 'GET') {
        return (await settings.get()) as never;
      }
      if (method === 'PUT') {
        await settings.save(body as Settings);
        return undefined as never;
      }
    }

    return notFound();
  };

  return { request, tasks, dayPlans, dayContexts, settings };
}
