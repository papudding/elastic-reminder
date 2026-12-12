import type { DayContext, DayPlan, Settings, Task, TaskKind, TaskStatus } from '../model/index.js';

export interface TaskFilter {
  status?: TaskStatus[];
  kind?: TaskKind;
  tag?: string;
  /** 传 null 表示只看顶层任务，传字符串表示只看该主任务的子任务。 */
  parentId?: string | null;
}

export interface TaskRepository {
  get(id: string): Promise<Task | null>;
  /** 一次取多个任务，省掉逐条查的往返。 */
  listByIds(ids: string[]): Promise<Task[]>;
  list(filter?: TaskFilter): Promise<Task[]>;
  insert(task: Task): Promise<void>;
  update(task: Task): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface DayPlanRepository {
  get(date: string): Promise<DayPlan>;
  save(plan: DayPlan): Promise<void>;
  listRange(from: string, to: string): Promise<DayPlan[]>;
}

export interface DayContextRepository {
  get(date: string): Promise<DayContext | null>;
  save(context: DayContext): Promise<void>;
  /** 导出用：按日期区间列出日上下文。 */
  listRange(from: string, to: string): Promise<DayContext[]>;
}

export interface SettingsRepository {
  get(): Promise<Settings>;
  save(settings: Settings): Promise<void>;
}
