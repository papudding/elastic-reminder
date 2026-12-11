import { NotImplementedError } from '../errors.js';
import type { CreateBusyBlockInput, DayContext, DayType } from '../model/index.js';
import { defaultDayContext } from '../rules/index.js';
import type { Clock, DayContextRepository, IdGenerator } from '../ports/index.js';

export interface DayContextServiceDeps {
  dayContexts: DayContextRepository;
  clock: Clock;
  ids: IdGenerator;
}

export class DayContextService {
  private readonly deps: DayContextServiceDeps;

  constructor(deps: DayContextServiceDeps) {
    this.deps = deps;
  }

  /** FR-40：未标记过的日期按自然周几给默认日类型。 */
  async getContext(date: string): Promise<DayContext> {
    const saved = await this.deps.dayContexts.get(date);
    return saved ?? defaultDayContext(date);
  }

  async setDayType(_date: string, _dayType: DayType): Promise<DayContext> {
    throw new NotImplementedError('FR-40 标记当天日类型');
  }

  async addBusyBlock(_date: string, _block: CreateBusyBlockInput): Promise<DayContext> {
    throw new NotImplementedError('FR-41 填入忙碌时段');
  }

  async removeBusyBlock(_date: string, _blockId: string): Promise<DayContext> {
    throw new NotImplementedError('FR-41 删除忙碌时段');
  }
}
