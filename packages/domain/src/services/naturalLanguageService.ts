import { ConflictError, NotImplementedError } from '../errors.js';
import type { Task } from '../model/index.js';
import type { AiAdvisor, TaskIntent, TaskRef } from '../ports/index.js';
import type { TaskPoolService } from './taskPoolService.js';

export interface NaturalLanguageServiceDeps {
  taskPool: TaskPoolService;
  /** 缺省即无法解析，只能调用 apply 执行已确认的意图。 */
  advisor?: AiAdvisor;
}

function toRef(task: Task): TaskRef {
  return { id: task.id, title: task.title, kind: task.kind, status: task.status };
}

/** P1：APP 内自然语言增删改任务（FR-75）。 */
export class NaturalLanguageService {
  private readonly deps: NaturalLanguageServiceDeps;

  constructor(deps: NaturalLanguageServiceDeps) {
    this.deps = deps;
  }

  /** 解析交给 AI 顾问，库里任务一并给它用于定位指代。 */
  async interpret(text: string): Promise<TaskIntent[]> {
    const advisor = this.deps.advisor;
    if (advisor === undefined) {
      throw new NotImplementedError('未配置 AI 服务，无法解析自然语言指令');
    }
    const tasks = await this.deps.taskPool.listPool();
    return advisor.parseInstruction({ text, tasks: tasks.map(toRef) });
  }

  /** 删除类意图必须由用户确认后才执行。 */
  async apply(intents: readonly TaskIntent[], confirmed: boolean): Promise<Task[]> {
    const affected: Task[] = [];
    for (const intent of intents) {
      affected.push(await this.applyOne(intent, confirmed));
    }
    return affected;
  }

  private async applyOne(intent: TaskIntent, confirmed: boolean): Promise<Task> {
    if (intent.action === 'create') {
      return this.create(intent);
    }
    if (intent.taskId === null) {
      throw new ConflictError('修改或删除任务需要指定是哪一条');
    }
    if (intent.action === 'update') {
      return this.deps.taskPool.updateTask(intent.taskId, {
        ...(intent.title === null ? {} : { title: intent.title }),
        ...(intent.weight === undefined ? {} : { weight: intent.weight }),
        ...(intent.tags === undefined ? {} : { tags: intent.tags }),
        ...(intent.cycle === undefined ? {} : { cycle: intent.cycle }),
        ...(intent.cycleWeekday === undefined ? {} : { cycleWeekday: intent.cycleWeekday }),
        ...(intent.estimatedMinutes === undefined ? {} : { estimatedMinutes: intent.estimatedMinutes }),
      });
    }

    if (!intent.requiresConfirmation) {
      throw new ConflictError('删除意图必须标记为需要确认');
    }
    if (!confirmed) {
      throw new ConflictError('删除任务需要先确认');
    }
    const task = await this.deps.taskPool.getTask(intent.taskId);
    await this.deps.taskPool.deleteTask(intent.taskId);
    return task;
  }

  private create(intent: TaskIntent): Promise<Task> {
    const title = intent.title?.trim() ?? '';
    if (title === '') {
      throw new ConflictError('新增任务需要标题');
    }
    const kind = intent.kind ?? 'flexible';
    const cycle = kind === 'routine' ? (intent.cycle ?? null) : null;
    if (kind === 'routine' && cycle === null) {
      throw new ConflictError('每日固定项必须指定周期');
    }
    const cycleWeekday = cycle === 'weekly' ? (intent.cycleWeekday ?? null) : null;
    if (cycle === 'weekly' && cycleWeekday === null) {
      throw new ConflictError('每周固定项需要说明是周几');
    }
    return this.deps.taskPool.createTask({
      title,
      kind,
      weight: intent.weight ?? 'medium',
      tags: intent.tags ?? [],
      cycle,
      cycleWeekday,
      estimatedMinutes: intent.estimatedMinutes ?? null,
    });
  }
}
