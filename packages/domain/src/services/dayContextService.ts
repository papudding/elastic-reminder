import { ConflictError, NotFoundError } from '../errors.js';
import {
  busyBlockSchema,
  createBusyBlockInputSchema,
  dayContextSchema,
  type CreateBusyBlockInput,
  type Cycle,
  type DayContext,
  type DayType,
  type UpdateBusyBlockInput,
} from '../model/index.js';
import { defaultDayContext, toMinutes } from '../rules/index.js';
import type { DayContextRepository, IdGenerator } from '../ports/index.js';

export interface DayContextServiceDeps {
  dayContexts: DayContextRepository;
  ids: IdGenerator;
}

export class DayContextService {
  /** 日程页用：一次拿一段日期的上下文。 */
  async listRange(from: string, to: string): Promise<DayContext[]> {
    const contexts = await this.deps.dayContexts.listRange(from, to);
    return contexts;
  }

  /** 改一段忙碌时段；只覆盖传进来的字段。 */
  async updateBusyBlock(date: string, blockId: string, patch: UpdateBusyBlockInput): Promise<DayContext> {
    const context = await this.getContext(date);
    const current = context.busyBlocks.find((block) => block.id === blockId);
    if (current === undefined) {
      throw new NotFoundError(`忙碌时段 ${blockId}`);
    }
    const merged = busyBlockSchema.parse({ ...current, ...patch });
    if (!merged.allDay && toMinutes(merged.start) >= toMinutes(merged.end)) {
      throw new ConflictError('忙碌时段的结束时间必须晚于开始时间');
    }
    const next = dayContextSchema.parse({
      ...context,
      busyBlocks: context.busyBlocks.map((block) => (block.id === blockId ? merged : block)),
    });
    await this.deps.dayContexts.save(next);
    return next;
  }

  private readonly deps: DayContextServiceDeps;

  constructor(deps: DayContextServiceDeps) {
    this.deps = deps;
  }

  /** FR-40：未标记过的日期按自然周几给默认日类型。 */
  async getContext(date: string): Promise<DayContext> {
    const saved = await this.deps.dayContexts.get(date);
    return saved ?? defaultDayContext(date);
  }

  async setDayType(date: string, dayType: DayType): Promise<DayContext> {
    const context = await this.getContext(date);
    const next = dayContextSchema.parse({ ...context, dayType });
    await this.deps.dayContexts.save(next);
    return next;
  }

  /** FR-34：调休等作息变化时临时改当天周期；null 恢复跟随自然周几。 */
  async setCycleOverride(date: string, override: Cycle | null): Promise<DayContext> {
    const context = await this.getContext(date);
    const next = dayContextSchema.parse({ ...context, cycleOverride: override });
    await this.deps.dayContexts.save(next);
    return next;
  }

  async addBusyBlock(date: string, block: CreateBusyBlockInput): Promise<DayContext> {
    const input = createBusyBlockInputSchema.parse(block);
    if (toMinutes(input.start) >= toMinutes(input.end)) {
      throw new ConflictError('忙碌时段的结束时间必须晚于开始时间');
    }
    const context = await this.getContext(date);
    const next = dayContextSchema.parse({
      ...context,
      busyBlocks: [...context.busyBlocks, { ...input, id: this.deps.ids.next() }],
    });
    await this.deps.dayContexts.save(next);
    return next;
  }

  async removeBusyBlock(date: string, blockId: string): Promise<DayContext> {
    const context = await this.getContext(date);
    const busyBlocks = context.busyBlocks.filter((block) => block.id !== blockId);
    if (busyBlocks.length === context.busyBlocks.length) {
      throw new NotFoundError(`忙碌时段 ${blockId}`);
    }
    const next = dayContextSchema.parse({ ...context, busyBlocks });
    await this.deps.dayContexts.save(next);
    return next;
  }
}
