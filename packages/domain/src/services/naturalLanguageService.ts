import { NotImplementedError } from '../errors.js';
import type { TaskIntent } from '../ports/index.js';

/** P1：APP 内自然语言增删改任务（FR-75）。 */
export class NaturalLanguageService {
  async interpret(_text: string): Promise<TaskIntent[]> {
    throw new NotImplementedError('FR-75 解析自然语言指令');
  }

  /** 删除类意图必须由用户确认后才执行。 */
  async apply(_intents: TaskIntent[], _confirmed: boolean): Promise<void> {
    throw new NotImplementedError('FR-75 执行自然语言指令');
  }
}
