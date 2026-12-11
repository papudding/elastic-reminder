import { NotFoundError, NotImplementedError } from '../errors.js';
import type { CreateTaskInput, Task, UpdateTaskInput } from '../model/index.js';
import type { Clock, IdGenerator, TaskFilter, TaskRepository } from '../ports/index.js';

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

  async createTask(_input: CreateTaskInput): Promise<Task> {
    throw new NotImplementedError('FR-01 新增任务');
  }

  async updateTask(_id: string, _input: UpdateTaskInput): Promise<Task> {
    throw new NotImplementedError('FR-01 编辑任务');
  }

  /** FR-01：删除属破坏性动作，调用方必须先过二次确认（FR-25 / FR-112）。 */
  async deleteTask(_id: string): Promise<void> {
    throw new NotImplementedError('FR-01 删除任务');
  }

  async archiveTask(_id: string): Promise<Task> {
    throw new NotImplementedError('FR-01 / FR-24 归档任务');
  }

  async addSubtask(_parentId: string, _input: CreateTaskInput): Promise<Task> {
    throw new NotImplementedError('FR-02 拆分子任务');
  }

  async toggleSubtask(_id: string, _done: boolean): Promise<Task> {
    throw new NotImplementedError('FR-02 / FR-23 勾选子任务并回写主任务进度');
  }

  /** FR-03：进度只前进不归零，未做满即视为未完成。 */
  async setProgress(_id: string, _progress: number): Promise<Task> {
    throw new NotImplementedError('FR-03 记录任务进度');
  }
}
