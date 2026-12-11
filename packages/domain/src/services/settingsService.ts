import { NotImplementedError } from '../errors.js';
import type { Settings } from '../model/index.js';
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
  async updateSettings(_patch: Partial<Settings>): Promise<Settings> {
    throw new NotImplementedError('FR-15 更新设置');
  }
}
