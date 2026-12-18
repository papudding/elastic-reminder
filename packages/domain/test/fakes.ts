import {
  NotFoundError,
  normalizeTag,
  settingsSchema,
  type Clock,
  type DayContext,
  type DayContextRepository,
  type DayPlan,
  type DayPlanRepository,
  type IdGenerator,
  type Notification,
  type Notifier,
  type RandomSource,
  type Settings,
  type SettingsRepository,
  type Task,
  type AiAdvisor,
  type DrawSuggestion,
  type TaskFilter,
  type TaskIntent,
  type TaskRef,
  type TaskRepository,
} from '../src/index.js';

function byOrderThenCreatedAt(a: Task, b: Task): number {
  return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
}

export class FakeTaskRepository implements TaskRepository {
  readonly items = new Map<string, Task>();

  async get(id: string): Promise<Task | null> {
    return this.items.get(id) ?? null;
  }

  async listByIds(ids: string[]): Promise<Task[]> {
    return ids
      .map((id) => this.items.get(id))
      .filter((task): task is Task => task !== undefined);
  }

  async list(filter?: TaskFilter): Promise<Task[]> {
    let result = [...this.items.values()];
    if (filter?.status !== undefined) {
      result = result.filter((task) => filter.status?.includes(task.status) === true);
    }
    if (filter?.kind !== undefined) {
      result = result.filter((task) => task.kind === filter.kind);
    }
    if (filter?.tag !== undefined) {
      const tag = normalizeTag(filter.tag);
      result = result.filter((task) => task.tags.some((item) => normalizeTag(item) === tag));
    }
    if (filter?.parentId !== undefined) {
      result = result.filter((task) => task.parentId === filter.parentId);
    }
    return result.sort(byOrderThenCreatedAt);
  }

  async insert(task: Task): Promise<void> {
    this.items.set(task.id, task);
  }

  async update(task: Task): Promise<void> {
    if (!this.items.has(task.id)) {
      throw new NotFoundError(`任务 ${task.id}`);
    }
    this.items.set(task.id, task);
  }

  async remove(id: string): Promise<void> {
    this.items.delete(id);
  }
}

export class FakeDayPlanRepository implements DayPlanRepository {
  readonly plans = new Map<string, DayPlan>();

  async get(date: string): Promise<DayPlan> {
    const plan = this.plans.get(date);
    return plan === undefined ? { date, entries: [] } : { date, entries: [...plan.entries] };
  }

  async save(plan: DayPlan): Promise<void> {
    this.plans.set(plan.date, { date: plan.date, entries: [...plan.entries] });
  }

  async listRange(from: string, to: string): Promise<DayPlan[]> {
    return [...this.plans.values()].filter((plan) => plan.date >= from && plan.date <= to);
  }
}

export class FakeDayContextRepository implements DayContextRepository {
  readonly contexts = new Map<string, DayContext>();

  async get(date: string): Promise<DayContext | null> {
    return this.contexts.get(date) ?? null;
  }

  async save(context: DayContext): Promise<void> {
    this.contexts.set(context.date, context);
  }

  async listRange(from: string, to: string): Promise<DayContext[]> {
    return [...this.contexts.values()]
      .filter((context) => context.date >= from && context.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date));
  }
}

export class FakeSettingsRepository implements SettingsRepository {
  private current: Settings = settingsSchema.parse({});

  async get(): Promise<Settings> {
    return this.current;
  }

  async save(settings: Settings): Promise<void> {
    this.current = settings;
  }
}

export class FixedClock implements Clock {
  private current: Date;

  constructor(iso = '2026-12-11T01:00:00.000Z') {
    this.current = new Date(iso);
  }

  now(): Date {
    return this.current;
  }

  advance(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }
}

export class SequenceIds implements IdGenerator {
  private counter = 0;

  next(): string {
    this.counter += 1;
    return `id-${this.counter}`;
  }
}

/** 按给定序列返回随机数，用完循环，便于复现抽取结果。 */
export class SequenceRandom implements RandomSource {
  private index = 0;

  constructor(private readonly values: number[] = [0]) {}

  next(): number {
    const value = this.values[this.index % this.values.length] ?? 0;
    this.index += 1;
    return value;
  }
}

export class FakeNotifier implements Notifier {
  readonly sent: Notification[] = [];

  async notify(notification: Notification): Promise<void> {
    this.sent.push(notification);
  }
}

export class FakeAdvisor implements AiAdvisor {
  readonly calls: { candidateIds: string[] }[] = [];
  readonly parseCalls: { text: string; tasks: readonly TaskRef[] }[] = [];
  suggestions: DrawSuggestion[] = [];
  intents: TaskIntent[] = [];
  error: Error | null = null;

  async recommendDraw(input: { date: string; candidates: Task[] }): Promise<DrawSuggestion[]> {
    this.calls.push({ candidateIds: input.candidates.map((task) => task.id) });
    if (this.error !== null) {
      throw this.error;
    }
    return this.suggestions;
  }

  async scheduleSlots(): Promise<DrawSuggestion[]> {
    return [];
  }

  async parseInstruction(input: { text: string; tasks: readonly TaskRef[] }): Promise<TaskIntent[]> {
    this.parseCalls.push({ text: input.text, tasks: input.tasks });
    if (this.error !== null) {
      throw this.error;
    }
    return this.intents;
  }
}
