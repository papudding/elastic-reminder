import { NotImplementedError } from '../errors.js';
import type { CreateTaskInput, DayPlan, Task, UpdateTaskInput } from '../model/index.js';
import type { Clock, DayPlanRepository, IdGenerator, TaskRepository } from '../ports/index.js';

export interface RoutineServiceDeps {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  clock: Clock;
  ids: IdGenerator;
}

export class RoutineService {
  private readonly deps: RoutineServiceDeps;

  constructor(deps: RoutineServiceDeps) {
    this.deps = deps;
  }

  /** FR-30：每日固定项独立分区，与弹性任务库分开管理。 */
  async listRoutines(): Promise<Task[]> {
    return this.deps.tasks.list({ kind: 'routine', parentId: null });
  }

  async createRoutine(_input: CreateTaskInput): Promise<Task> {
    throw new NotImplementedError('FR-30 新增每日固定项');
  }

  async updateRoutine(_id: string, _input: UpdateTaskInput): Promise<Task> {
    throw new NotImplementedError('FR-30 编辑每日固定项');
  }

  async deleteRoutine(_id: string): Promise<void> {
    throw new NotImplementedError('FR-30 删除每日固定项');
  }

  /** FR-31 / FR-32 / FR-33：按周期投放进今日列表最前，不占弹性抽取名额。 */
  async materializeForDate(_date: string): Promise<DayPlan> {
    throw new NotImplementedError('FR-33 固定项按周期投放');
  }
}
