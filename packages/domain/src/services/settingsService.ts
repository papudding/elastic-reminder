import { ConflictError } from '../errors.js';
import {
  closingTimeIssue,
  schedulingWindowIssue,
  settingsSchema,
  type Settings,
} from '../model/index.js';
import type { SettingsRepository } from '../ports/index.js';

export interface SettingsServiceDeps {
  settings: SettingsRepository;
}

export class SettingsService {
  private readonly deps: SettingsServiceDeps;

  constructor(deps: SettingsServiceDeps) {
    this.deps = deps;
  }

  async getSettings(): Promise<Settings> {
    return this.deps.settings.get();
  }

  /** FR-15 / FR-16：抽取粒度与标签比例写入设置。 */
  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const current = await this.deps.settings.get();
    const next = settingsSchema.parse({ ...current, ...patch });
    if (next.drawCountMin > next.drawCountMax) {
      throw new ConflictError('抽取条数下限不能大于上限');
    }
    const closingIssue = closingTimeIssue(next);
    if (closingIssue !== null) {
      throw new ConflictError(closingIssue);
    }
    const windowIssue = schedulingWindowIssue(next);
    if (windowIssue !== null) {
      throw new ConflictError(windowIssue);
    }
    await this.deps.settings.save(next);
    return next;
  }
}
