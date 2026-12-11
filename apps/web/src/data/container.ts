import {
  NotImplementedError,
  type Clock,
  type DayContextRepository,
  type DayPlanRepository,
  type IdGenerator,
  type SettingsRepository,
  type TaskRepository,
} from '@elastic-reminder/domain';

/** P0 目标：IndexedDB 仓储（离线可用 NFR-03）。当前只有端口，页面尚未接入数据层。 */
export interface AppContainer {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  dayContexts: DayContextRepository;
  settings: SettingsRepository;
  clock: Clock;
  ids: IdGenerator;
}

export function createContainer(): AppContainer {
  throw new NotImplementedError('本地 IndexedDB 仓储');
}
