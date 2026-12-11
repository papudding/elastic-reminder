import {
  DailyFlowService,
  DayContextService,
  DrawService,
  RoutineService,
  SettingsService,
  TaskPoolService,
  TodayService,
} from '../src/index.js';
import {
  FakeDayContextRepository,
  FakeDayPlanRepository,
  FakeSettingsRepository,
  FakeTaskRepository,
  FixedClock,
  SequenceIds,
  SequenceRandom,
} from './fakes.js';

export function createHarness(randomValues: number[] = [0]) {
  const tasks = new FakeTaskRepository();
  const dayPlans = new FakeDayPlanRepository();
  const dayContexts = new FakeDayContextRepository();
  const settings = new FakeSettingsRepository();
  const clock = new FixedClock();
  const ids = new SequenceIds();
  const random = new SequenceRandom(randomValues);

  const taskPool = new TaskPoolService({ tasks, clock, ids });
  const today = new TodayService({ dayPlans, tasks, clock, ids });
  const draw = new DrawService({ tasks, dayPlans, dayContexts, settings, clock, ids, random });
  const routines = new RoutineService({ taskPool, tasks, dayPlans, dayContexts, clock, ids });
  const dayContext = new DayContextService({ dayContexts, ids });
  const settingsService = new SettingsService({ settings });
  const dailyFlow = new DailyFlowService({ today, draw, routines });

  return {
    tasks,
    dayPlans,
    dayContexts,
    settings,
    clock,
    ids,
    random,
    taskPool,
    today,
    draw,
    routines,
    dayContext,
    settingsService,
    dailyFlow,
  };
}

export type Harness = ReturnType<typeof createHarness>;
