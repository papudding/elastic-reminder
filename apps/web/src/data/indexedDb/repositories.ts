import {
  settingsSchema,
  todayEntrySchema,
  type DayContext,
  type DayContextRepository,
  type DayPlan,
  type DayPlanRepository,
  type Settings,
  type SettingsRepository,
  type Task,
  type TaskFilter,
  type TaskRepository,
  type TodayEntry,
} from '@elastic-reminder/domain';
import type { LocalDatabase } from './database';

function byOrderThenCreatedAt(a: Task, b: Task): number {
  return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
}

function byOrder(a: TodayEntry, b: TodayEntry): number {
  return a.order - b.order;
}

export class IndexedDbTaskRepository implements TaskRepository {
  private readonly db: LocalDatabase;

  constructor(db: LocalDatabase) {
    this.db = db;
  }

  async get(id: string): Promise<Task | null> {
    return (await this.db.get('tasks', id)) ?? null;
  }

  async listByIds(ids: string[]): Promise<Task[]> {
    const found = await Promise.all(ids.map((id) => this.db.get('tasks', id)));
    return found.filter((task): task is Task => task !== undefined && task !== null);
  }

  async list(filter?: TaskFilter): Promise<Task[]> {
    let result = await this.db.getAll('tasks');
    if (filter?.status !== undefined) {
      result = result.filter((task) => filter.status?.includes(task.status) === true);
    }
    if (filter?.kind !== undefined) {
      result = result.filter((task) => task.kind === filter.kind);
    }
    if (filter?.tag !== undefined) {
      result = result.filter((task) => task.tags.includes(filter.tag as string));
    }
    if (filter?.parentId !== undefined) {
      result = result.filter((task) => task.parentId === filter.parentId);
    }
    return result.sort(byOrderThenCreatedAt);
  }

  async insert(task: Task): Promise<void> {
    await this.db.put('tasks', task);
  }

  async update(task: Task): Promise<void> {
    await this.db.put('tasks', task);
  }

  async remove(id: string): Promise<void> {
    const transaction = this.db.transaction(['tasks', 'todayEntries'], 'readwrite');
    const tasks = transaction.objectStore('tasks');
    const entries = transaction.objectStore('todayEntries');

    const allTasks = await tasks.getAll();
    for (const task of allTasks) {
      if (task.id === id || task.parentId === id) {
        await tasks.delete(task.id);
      }
    }
    const allEntries = await entries.getAll();
    for (const entry of allEntries) {
      if (entry.taskId === id || allTasks.some((task) => task.parentId === id && task.id === entry.taskId)) {
        await entries.delete(entry.id);
      }
    }
    await transaction.done;
  }
}

export class IndexedDbDayPlanRepository implements DayPlanRepository {
  private readonly db: LocalDatabase;

  constructor(db: LocalDatabase) {
    this.db = db;
  }

  async get(date: string): Promise<DayPlan> {
    const all = await this.db.getAll('todayEntries');
    // 旧记录可能缺后加的字段，读时按 schema 补默认值。
    return {
      date,
      entries: all
        .filter((entry) => entry.date === date)
        .map((entry) => todayEntrySchema.parse(entry))
        .sort(byOrder),
    };
  }

  async save(plan: DayPlan): Promise<void> {
    const transaction = this.db.transaction('todayEntries', 'readwrite');
    const store = transaction.objectStore('todayEntries');
    const all = await store.getAll();
    for (const entry of all) {
      if (entry.date === plan.date) {
        await store.delete(entry.id);
      }
    }
    for (const entry of plan.entries) {
      await store.put(entry);
    }
    await transaction.done;
  }

  async listRange(from: string, to: string): Promise<DayPlan[]> {
    const all = await this.db.getAll('todayEntries');
    const plans = new Map<string, DayPlan>();
    for (const entry of all) {
      if (entry.date < from || entry.date > to) {
        continue;
      }
      const plan = plans.get(entry.date) ?? { date: entry.date, entries: [] };
      plan.entries.push(todayEntrySchema.parse(entry));
      plans.set(entry.date, plan);
    }
    return [...plans.values()].map((plan) => ({ date: plan.date, entries: plan.entries.sort(byOrder) }));
  }
}

export class IndexedDbDayContextRepository implements DayContextRepository {
  private readonly db: LocalDatabase;

  constructor(db: LocalDatabase) {
    this.db = db;
  }

  async get(date: string): Promise<DayContext | null> {
    return (await this.db.get('dayContexts', date)) ?? null;
  }

  async save(context: DayContext): Promise<void> {
    await this.db.put('dayContexts', context);
  }

  async listRange(from: string, to: string): Promise<DayContext[]> {
    const all = await this.db.getAll('dayContexts');
    return all
      .filter((context) => context.date >= from && context.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date));
  }
}

export class IndexedDbSettingsRepository implements SettingsRepository {
  private readonly db: LocalDatabase;

  constructor(db: LocalDatabase) {
    this.db = db;
  }

  async get(): Promise<Settings> {
    const record = await this.db.get('settings', 1);
    return settingsSchema.parse(record === undefined ? {} : record.payload);
  }

  async save(settings: Settings): Promise<void> {
    await this.db.put('settings', { id: 1, payload: settings });
  }
}
