import { ConflictError, NotFoundError } from '../errors.js';
import {
  createTaskInputSchema,
  taskSchema,
  updateTaskInputSchema,
  type CreateTaskInput,
  type Task,
  type UpdateTaskInput,
} from '../model/index.js';
import type { Clock, IdGenerator, TaskFilter, TaskRepository } from '../ports/index.js';
import { assertTransition, clampProgress, deriveProgress } from '../rules/index.js';
import { refreshParentProgress } from './parentProgress.js';

export interface TaskPoolServiceDeps {
  tasks: TaskRepository;
  clock: Clock;
  ids: IdGenerator;
}

export class TaskPoolService {
  private readonly deps: TaskPoolServiceDeps;

  constructor(deps: TaskPoolServiceDeps) {
    this.deps = deps;
  }

  /** FR-01 / FR-06：任务库列表，筛选条件由调用方给出。 */
  async listPool(filter?: TaskFilter): Promise<Task[]> {
    return this.deps.tasks.list(filter);
  }

  async getTask(id: string): Promise<Task> {
    const task = await this.deps.tasks.get(id);
    if (task === null) {
      throw new NotFoundError(`任务 ${id}`);
    }
    return task;
  }

  async createTask(input: CreateTaskInput): Promise<Task> {
    const parsed = createTaskInputSchema.parse(input);
    const parent = parsed.parentId === null ? null : await this.getTask(parsed.parentId);
    if (parent !== null && parent.parentId !== null) {
      throw new ConflictError('只有主任务可以拆分子任务');
    }

    const siblings = await this.deps.tasks.list({ parentId: parsed.parentId });
    const now = this.now();
    const task = taskSchema.parse({
      ...parsed,
      kind: parent === null ? parsed.kind : parent.kind,
      id: this.deps.ids.next(),
      order: siblings.length,
      progress: 0,
      status: 'pool',
      lastTouchedAt: now,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
    });
    await this.deps.tasks.insert(task);
    if (parent !== null) {
      await refreshParentProgress(this.deps.tasks, parent.id, now);
    }
    return task;
  }

  async updateTask(id: string, input: UpdateTaskInput): Promise<Task> {
    const task = await this.getTask(id);
    const patch = updateTaskInputSchema.parse(input);
    const now = this.now();
    // FR-75：换周期时顺手把周几对齐，避免留下「每天 + 周三」这种矛盾数据。
    const nextCycle = patch.cycle === undefined ? task.cycle : patch.cycle;
    const nextWeekday =
      nextCycle === 'weekly'
        ? (patch.cycleWeekday === undefined ? task.cycleWeekday : patch.cycleWeekday)
        : null;
    const nextWeekdays =
      nextCycle === 'weekly'
        ? (patch.cycleWeekdays === undefined ? (task.cycleWeekdays ?? []) : patch.cycleWeekdays)
        : [];
    const updated = taskSchema.parse({
      ...task,
      ...patch,
      cycle: nextCycle,
      cycleWeekday: nextWeekday,
      cycleWeekdays: nextWeekdays,
      updatedAt: now,
      lastTouchedAt: now,
    });
    await this.deps.tasks.update(updated);
    return updated;
  }

  /** FR-01：删除属破坏性动作，调用方必须先过二次确认（FR-25 / FR-112）。 */
  async deleteTask(id: string): Promise<void> {
    const task = await this.getTask(id);
    const children = await this.deps.tasks.list({ parentId: task.id });
    for (const child of children) {
      await this.deps.tasks.remove(child.id);
    }
    await this.deps.tasks.remove(task.id);
    if (task.parentId !== null) {
      await refreshParentProgress(this.deps.tasks, task.parentId, this.now());
    }
  }

  async archiveTask(id: string): Promise<Task> {
    const task = await this.getTask(id);
    assertTransition(task.status, 'archived');
    const now = this.now();
    const updated = taskSchema.parse({
      ...task,
      status: 'archived',
      archivedAt: now,
      updatedAt: now,
      lastTouchedAt: now,
    });
    await this.deps.tasks.update(updated);
    return updated;
  }

  /** 归档视图：把做完的任务放回库里重新做，进度归零。 */
  async restoreTask(id: string): Promise<Task> {
    const task = await this.getTask(id);
    if (task.status !== 'archived') {
      throw new ConflictError('只有已归档的任务可以放回库里');
    }
    const now = this.now();
    const restored = taskSchema.parse({
      ...task,
      status: 'pool',
      progress: 0,
      archivedAt: null,
      updatedAt: now,
      lastTouchedAt: now,
    });
    await this.deps.tasks.update(restored);
    return restored;
  }

  async addSubtask(parentId: string, input: CreateTaskInput): Promise<Task> {
    const parent = await this.getTask(parentId);
    if (parent.parentId !== null) {
      throw new ConflictError('只有主任务可以拆分子任务');
    }
    return this.createTask({ ...createTaskInputSchema.parse(input), parentId: parent.id, kind: parent.kind });
  }

  /**
   * 撤销一次「拆子任务」：只开放给还没动过的子任务（进度 0、还在库里）。
   * 动过的子任务删掉会丢进度，不如让用户先归档父任务。
   */
  async removeSubtask(id: string): Promise<void> {
    const subtask = await this.getTask(id);
    if (subtask.parentId === null) {
      throw new ConflictError('这不是子任务，删主任务请用删除');
    }
    if (subtask.progress !== 0 || subtask.status !== 'pool') {
      throw new ConflictError('这条子任务已经动过，撤销会丢进度；可以归档父任务');
    }
    await this.deps.tasks.remove(subtask.id);
    await refreshParentProgress(this.deps.tasks, subtask.parentId, this.now(), {
      whenNoSubtasks: 'reset',
    });
  }

  async toggleSubtask(id: string, done: boolean): Promise<Task> {
    const subtask = await this.getTask(id);
    if (subtask.parentId === null) {
      throw new ConflictError('只有子任务可以勾选完成');
    }
    const parent = await this.getTask(subtask.parentId);

    // 子任务的勾选是独立于主任务生命周期的小状态，不走 status.ts 的流转表。
    const checkable = subtask.status === 'pool' || subtask.status === 'today';
    if (done && !checkable) {
      throw new ConflictError('当前状态不能勾选完成');
    }
    if (!done && subtask.status !== 'done') {
      throw new ConflictError('只有已完成的子任务可以取消勾选');
    }

    const now = this.now();
    const updatedSubtask = taskSchema.parse({
      ...subtask,
      status: done ? 'done' : 'pool',
      progress: done ? 100 : 0,
      updatedAt: now,
      lastTouchedAt: now,
    });
    await this.deps.tasks.update(updatedSubtask);

    await refreshParentProgress(this.deps.tasks, parent.id, now);

    return updatedSubtask;
  }

  /**
   * 启动校正：父进度是派生值的缓存，历史上拆/删子任务漏了重算。
   * 只改进度不一致的行，不动 updatedAt / lastTouchedAt；重复执行返回 0。
   */
  async reconcileSubtaskProgress(): Promise<number> {
    const all = await this.deps.tasks.list();
    const byId = new Map(all.map((task) => [task.id, task]));
    const childrenByParent = new Map<string, Task[]>();
    for (const task of all) {
      if (task.parentId === null) {
        continue;
      }
      const children = childrenByParent.get(task.parentId) ?? [];
      children.push(task);
      childrenByParent.set(task.parentId, children);
    }

    let repaired = 0;
    for (const [parentId, children] of childrenByParent) {
      const parent = byId.get(parentId);
      if (parent === undefined) {
        continue;
      }
      const progress = deriveProgress(parent, children);
      if (progress === parent.progress) {
        continue;
      }
      await this.deps.tasks.update(taskSchema.parse({ ...parent, progress }));
      repaired += 1;
    }
    return repaired;
  }

  /** FR-03：进度只前进不归零，未做满即视为未完成。 */
  async setProgress(id: string, progress: number): Promise<Task> {
    const task = await this.getTask(id);
    const children = await this.deps.tasks.list({ parentId: task.id });
    if (children.length > 0) {
      throw new ConflictError('有子任务的任务，进度由子任务决定');
    }
    const now = this.now();
    const updated = taskSchema.parse({
      ...task,
      progress: clampProgress(progress),
      updatedAt: now,
      lastTouchedAt: now,
    });
    await this.deps.tasks.update(updated);
    return updated;
  }

  private now(): string {
    return this.deps.clock.now().toISOString();
  }
}
