import {
  DailyFlowService,
  DayContextService,
  DrawService,
  ReviewNodeService,
  RoutineService,
  SettingsService,
  StaleGovernanceService,
  TaskPoolService,
  TodayService,
  type Clock,
  type IdGenerator,
  type RandomSource,
} from '@elastic-reminder/domain';
import { openLocalDatabase } from './indexedDb/database';
import {
  IndexedDbDayContextRepository,
  IndexedDbDayPlanRepository,
  IndexedDbSettingsRepository,
  IndexedDbTaskRepository,
} from './indexedDb/repositories';
import { createBrowserNotifier } from './notifier';

const systemClock: Clock = { now: () => new Date() };
const systemRandom: RandomSource = { next: () => Math.random() };

function createIdGenerator(): IdGenerator {
  return {
    next: () =>
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  };
}

export interface AppContainer {
  taskPool: TaskPoolService;
  today: TodayService;
  draw: DrawService;
  routines: RoutineService;
  dayContext: DayContextService;
  settings: SettingsService;
  dailyFlow: DailyFlowService;
  reviewNode: ReviewNodeService;
  stale: StaleGovernanceService;
}

/** FR-110 / NFR-03：单用户本地数据，离线可用，数据存在浏览器 IndexedDB 里。 */
export async function createContainer(): Promise<AppContainer> {
  const db = await openLocalDatabase();
  const tasks = new IndexedDbTaskRepository(db);
  const dayPlans = new IndexedDbDayPlanRepository(db);
  const dayContexts = new IndexedDbDayContextRepository(db);
  const settings = new IndexedDbSettingsRepository(db);
  const clock = systemClock;
  const ids = createIdGenerator();

  const taskPool = new TaskPoolService({ tasks, clock, ids });
  const today = new TodayService({ dayPlans, tasks, clock, ids });
  const draw = new DrawService({ tasks, dayPlans, dayContexts, settings, clock, ids, random: systemRandom });
  const routines = new RoutineService({ taskPool, tasks, dayPlans, dayContexts, clock, ids });
  const dailyFlow = new DailyFlowService({ today, draw, routines });

  return {
    taskPool,
    today,
    draw,
    routines,
    dayContext: new DayContextService({ dayContexts, ids }),
    settings: new SettingsService({ settings }),
    dailyFlow,
    reviewNode: new ReviewNodeService({
      dailyFlow,
      today,
      draw,
      settings,
      notifier: createBrowserNotifier(),
    }),
    stale: new StaleGovernanceService({ tasks, settings, clock }),
  };
}
