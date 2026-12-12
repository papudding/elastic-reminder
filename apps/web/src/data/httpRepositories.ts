import type {
  DayContext,
  DayContextRepository,
  DayPlan,
  DayPlanRepository,
  Settings,
  SettingsRepository,
  Task,
  TaskFilter,
  TaskRepository,
} from '@elastic-reminder/domain';
import { createHttpClient, HttpError, type HttpRequest } from './httpClient';

export class HttpTaskRepository implements TaskRepository {
  private readonly request: HttpRequest;

  constructor(request: HttpRequest = createHttpClient()) {
    this.request = request;
  }

  async get(id: string): Promise<Task | null> {
    try {
      return await this.request<Task>(`/tasks/${encodeURIComponent(id)}`);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  async listByIds(ids: string[]): Promise<Task[]> {
    if (ids.length === 0) {
      return [];
    }
    return this.request<Task[]>(`/tasks?ids=${encodeURIComponent(ids.join(','))}`);
  }

  async list(filter: TaskFilter = {}): Promise<Task[]> {
    const params = new URLSearchParams();
    if (filter.status !== undefined) {
      params.set('status', filter.status.join(','));
    }
    if (filter.kind !== undefined) {
      params.set('kind', filter.kind);
    }
    if (filter.tag !== undefined) {
      params.set('tag', filter.tag);
    }
    if (filter.parentId !== undefined) {
      params.set('parentId', filter.parentId ?? 'null');
    }
    const query = params.toString();
    return this.request<Task[]>(query === '' ? '/tasks' : `/tasks?${query}`);
  }

  async insert(task: Task): Promise<void> {
    await this.request<Task>('/tasks', { method: 'POST', body: JSON.stringify(task) });
  }

  async update(task: Task): Promise<void> {
    await this.request<Task>(`/tasks/${encodeURIComponent(task.id)}`, {
      method: 'PUT',
      body: JSON.stringify(task),
    });
  }

  async remove(id: string): Promise<void> {
    await this.request<void>(`/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
}

export class HttpDayPlanRepository implements DayPlanRepository {
  private readonly request: HttpRequest;

  constructor(request: HttpRequest = createHttpClient()) {
    this.request = request;
  }

  async get(date: string): Promise<DayPlan> {
    return this.request<DayPlan>(`/day-plans/${encodeURIComponent(date)}`);
  }

  async save(plan: DayPlan): Promise<void> {
    await this.request<void>(`/day-plans/${encodeURIComponent(plan.date)}`, {
      method: 'PUT',
      body: JSON.stringify(plan),
    });
  }

  async listRange(from: string, to: string): Promise<DayPlan[]> {
    const query = new URLSearchParams({ from, to }).toString();
    return this.request<DayPlan[]>(`/day-plans?${query}`);
  }
}

export class HttpDayContextRepository implements DayContextRepository {
  private readonly request: HttpRequest;

  constructor(request: HttpRequest = createHttpClient()) {
    this.request = request;
  }

  async get(date: string): Promise<DayContext | null> {
    return this.request<DayContext | null>(`/day-contexts/${encodeURIComponent(date)}`);
  }

  async save(context: DayContext): Promise<void> {
    await this.request<void>(`/day-contexts/${encodeURIComponent(context.date)}`, {
      method: 'PUT',
      body: JSON.stringify(context),
    });
  }

  async listRange(from: string, to: string): Promise<DayContext[]> {
    const query = new URLSearchParams({ from, to }).toString();
    return this.request<DayContext[]>(`/day-contexts?${query}`);
  }
}

export class HttpSettingsRepository implements SettingsRepository {
  private readonly request: HttpRequest;

  constructor(request: HttpRequest = createHttpClient()) {
    this.request = request;
  }

  async get(): Promise<Settings> {
    return this.request<Settings>('/settings');
  }

  async save(settings: Settings): Promise<void> {
    await this.request<void>('/settings', { method: 'PUT', body: JSON.stringify(settings) });
  }
}
