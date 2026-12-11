import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  DailyFlowService,
  DayContextService,
  DrawService,
  RoutineService,
  SettingsService,
  TaskPoolService,
  TodayService,
  type Clock,
  type DayContextRepository,
  type DayPlanRepository,
  type IdGenerator,
  type RandomSource,
  type SettingsRepository,
  type TaskRepository,
} from '@elastic-reminder/domain';
import { openDatabase } from './db/database.js';
import {
  SqliteDayContextRepository,
  SqliteDayPlanRepository,
  SqliteSettingsRepository,
  SqliteTaskRepository,
} from './repositories/index.js';

const systemClock: Clock = { now: () => new Date() };
const uuidGenerator: IdGenerator = { next: () => randomUUID() };
const systemRandom: RandomSource = { next: () => Math.random() };

export interface ServerContainer {
  db: DatabaseSync;
  repositories: {
    tasks: TaskRepository;
    dayPlans: DayPlanRepository;
    dayContexts: DayContextRepository;
    settings: SettingsRepository;
  };
  services: {
    taskPool: TaskPoolService;
    today: TodayService;
    draw: DrawService;
    routines: RoutineService;
    dayContext: DayContextService;
    settings: SettingsService;
    dailyFlow: DailyFlowService;
  };
}

export function createContainer(dbPath: string): ServerContainer {
  const db = openDatabase(dbPath);
  const repositories = {
    tasks: new SqliteTaskRepository(db),
    dayPlans: new SqliteDayPlanRepository(db),
    dayContexts: new SqliteDayContextRepository(db),
    settings: new SqliteSettingsRepository(db),
  };

  const taskPool = new TaskPoolService({ tasks: repositories.tasks, clock: systemClock, ids: uuidGenerator });
  const today = new TodayService({
    dayPlans: repositories.dayPlans,
    tasks: repositories.tasks,
    clock: systemClock,
    ids: uuidGenerator,
  });
  const draw = new DrawService({
    tasks: repositories.tasks,
    dayPlans: repositories.dayPlans,
    dayContexts: repositories.dayContexts,
    settings: repositories.settings,
    clock: systemClock,
    ids: uuidGenerator,
    random: systemRandom,
  });
  const routines = new RoutineService({
    taskPool,
    tasks: repositories.tasks,
    dayPlans: repositories.dayPlans,
    dayContexts: repositories.dayContexts,
    clock: systemClock,
    ids: uuidGenerator,
  });

  return {
    db,
    repositories,
    services: {
      taskPool,
      today,
      draw,
      routines,
      dayContext: new DayContextService({ dayContexts: repositories.dayContexts, ids: uuidGenerator }),
      settings: new SettingsService({ settings: repositories.settings }),
      dailyFlow: new DailyFlowService({ today, draw, routines }),
    },
  };
}
