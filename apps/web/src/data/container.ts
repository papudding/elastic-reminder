import {
  DailyFlowService,
  DayContextService,
  DrawService,
  ExportService,
  ImportService,
  NaturalLanguageService,
  ReviewNodeService,
  RoutineService,
  ScheduleService,
  SettingsService,
  StaleGovernanceService,
  StatsService,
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
import { HttpAdvisor } from './httpAdvisor';
import { createBrowserNotifier } from './notifier';

const systemClock: Clock = { now: () => new Date() };
const systemRandom: RandomSource = { next: () => Math.random() };

/**
 * 本地数据的多步写入不是原子的；界面操作与回顾节点定时器并发时，
 * 先后读到的旧计划会互相覆盖。容器出口统一排队串行执行，内部依赖保持原对象避免死锁。
 */
function createSerializer() {
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <R>(run: () => Promise<R>): Promise<R> => {
    const result = tail.then(run);
    tail = result.catch(() => undefined);
    return result;
  };
  return function serialize<T extends object>(service: T): T {
    return new Proxy(service, {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') {
          return value;
        }
        return (...args: unknown[]) =>
          enqueue(() => (value as (...params: unknown[]) => Promise<unknown>).apply(target, args));
      },
    });
  };
}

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
  stats: StatsService;
  exportService: ExportService;
  importService: ImportService;
  schedule: ScheduleService;
  naturalLanguage: NaturalLanguageService;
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
  const advisor = new HttpAdvisor({ dayPlans, tasks });
  const draw = new DrawService({
    tasks,
    dayPlans,
    dayContexts,
    settings,
    clock,
    ids,
    random: systemRandom,
    advisor,
  });
  const routines = new RoutineService({ taskPool, tasks, dayPlans, dayContexts, clock, ids });
  const dailyFlow = new DailyFlowService({ today, draw, routines });
  const dayContext = new DayContextService({ dayContexts, ids });
  const settingsService = new SettingsService({ settings });
  const reviewNode = new ReviewNodeService({
    dailyFlow,
    today,
    draw,
    routines,
    settings,
    notifier: createBrowserNotifier(),
  });
  const stale = new StaleGovernanceService({ tasks, settings, clock });
  const stats = new StatsService({ dayPlans, tasks, settings, stale });
  const exportService = new ExportService({ tasks, dayPlans, settings, dayContexts, clock });
  const importService = new ImportService({ tasks, dayPlans, settings, dayContexts });
  const schedule = new ScheduleService({ dayPlans, dayContexts, tasks });
  const naturalLanguage = new NaturalLanguageService({ taskPool, advisor });

  const serialize = createSerializer();
  return {
    taskPool: serialize(taskPool),
    today: serialize(today),
    draw: serialize(draw),
    routines: serialize(routines),
    dayContext: serialize(dayContext),
    settings: serialize(settingsService),
    dailyFlow: serialize(dailyFlow),
    reviewNode: serialize(reviewNode),
    stale: serialize(stale),
    stats: serialize(stats),
    exportService: serialize(exportService),
    importService: serialize(importService),
    schedule: serialize(schedule),
    naturalLanguage: serialize(naturalLanguage),
  };
}
