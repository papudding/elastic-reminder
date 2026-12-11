import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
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

  return {
    db,
    repositories,
    services: {
      taskPool: new TaskPoolService({ tasks: repositories.tasks, clock: systemClock, ids: uuidGenerator }),
      today: new TodayService({ dayPlans: repositories.dayPlans, tasks: repositories.tasks }),
      draw: new DrawService({
        tasks: repositories.tasks,
        dayPlans: repositories.dayPlans,
        settings: repositories.settings,
      }),
      routines: new RoutineService({
        tasks: repositories.tasks,
        dayPlans: repositories.dayPlans,
        clock: systemClock,
        ids: uuidGenerator,
      }),
      dayContext: new DayContextService({
        dayContexts: repositories.dayContexts,
        clock: systemClock,
        ids: uuidGenerator,
      }),
      settings: new SettingsService({ settings: repositories.settings }),
    },
  };
}
