import { z } from 'zod';
import { ConflictError } from '../errors.js';
import { dayContextSchema, dayPlanSchema, settingsSchema, taskSchema, type DayPlan } from '../model/index.js';
import type { DayContextRepository, DayPlanRepository, SettingsRepository, TaskRepository } from '../ports/index.js';

const bundleSchema = z.object({
  version: z.number(),
  exportedAt: z.string().optional(),
  tasks: z.array(taskSchema),
  dayPlans: z.array(dayPlanSchema),
  /** 旧版导出文件没有这两项，缺省即不动本地数据。 */
  settings: settingsSchema.optional(),
  dayContexts: z.array(dayContextSchema).optional(),
});

export interface ImportResult {
  tasks: number;
  dayPlans: number;
  dayContexts: number;
  settings: boolean;
}

export interface ImportServiceDeps {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  settings: SettingsRepository;
  dayContexts: DayContextRepository;
}

/** NFR-06：把导出文件导回来。同 id 覆盖、本地其余数据保留，不做整库清空。 */
export class ImportService {
  private readonly deps: ImportServiceDeps;

  constructor(deps: ImportServiceDeps) {
    this.deps = deps;
  }

  async importBundle(bundle: unknown): Promise<ImportResult> {
    const parsed = bundleSchema.parse(bundle);
    if (parsed.version !== 1) {
      throw new ConflictError(`不支持的导出文件版本：${parsed.version}`);
    }

    for (const task of parsed.tasks) {
      const existing = await this.deps.tasks.get(task.id);
      if (existing === null) {
        await this.deps.tasks.insert(task);
      } else {
        await this.deps.tasks.update(task);
      }
    }

    for (const plan of parsed.dayPlans) {
      await this.deps.dayPlans.save(await this.mergePlan(plan));
    }

    for (const context of parsed.dayContexts ?? []) {
      await this.deps.dayContexts.save(context);
    }

    if (parsed.settings !== undefined) {
      if (parsed.settings.drawCountMin > parsed.settings.drawCountMax) {
        throw new ConflictError('抽取条数下限不能大于上限');
      }
      await this.deps.settings.save(parsed.settings);
    }

    return {
      tasks: parsed.tasks.length,
      dayPlans: parsed.dayPlans.length,
      dayContexts: parsed.dayContexts?.length ?? 0,
      settings: parsed.settings !== undefined,
    };
  }

  private async mergePlan(imported: DayPlan): Promise<DayPlan> {
    const local = await this.deps.dayPlans.get(imported.date);
    const byId = new Map(local.entries.map((entry) => [entry.id, entry]));
    for (const entry of imported.entries) {
      byId.set(entry.id, entry);
    }
    return { date: imported.date, entries: [...byId.values()] };
  }
}
