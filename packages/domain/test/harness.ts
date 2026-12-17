import {
  DailyFlowService,
  DayContextService,
  DrawService,
  ExportService,
  ImportService,
  ReviewNodeService,
  RoutineService,
  ScheduleService,
  SettingsService,
  StaleGovernanceService,
  StatsService,
  TaskPoolService,
  TodayService,
  type AiAdvisor,
} from '../src/index.js';
import {
  FakeDayContextRepository,
  FakeDayPlanRepository,
  FakeNotifier,
  FakeSettingsRepository,
  FakeTaskRepository,
  FixedClock,
  SequenceIds,
  SequenceRandom,
} from './fakes.js';

export function createHarness(
  randomValues: number[] = [0],
  advisor?: AiAdvisor,
  options: { clockIso?: string } = {},
) {
  const tasks = new FakeTaskRepository();
  const dayPlans = new FakeDayPlanRepository();
  const dayContexts = new FakeDayContextRepository();
  const settings = new FakeSettingsRepository();
  const clock = new FixedClock(options.clockIso);
  const ids = new SequenceIds();
  const random = new SequenceRandom(randomValues);

  const taskPool = new TaskPoolService({ tasks, clock, ids });
  const today = new TodayService({ dayPlans, tasks, clock, ids });
  const schedule = new ScheduleService({ dayPlans, dayContexts, tasks, settings, clock });
  const draw = new DrawService({ tasks, dayPlans, dayContexts, settings, clock, ids, random, advisor, schedule });
  const routines = new RoutineService({ taskPool, tasks, dayPlans, dayContexts, clock, ids });
  const dayContext = new DayContextService({ dayContexts, ids });
  const settingsService = new SettingsService({ settings });
  const dailyFlow = new DailyFlowService({ today, draw, routines });
  const notifier = new FakeNotifier();
  const reviewNode = new ReviewNodeService({ dailyFlow, today, draw, routines, settings, notifier });
  const stale = new StaleGovernanceService({ tasks, settings, clock });
  const stats = new StatsService({ dayPlans, tasks, settings, stale });
  const exportService = new ExportService({ tasks, dayPlans, settings, dayContexts, clock });
  const importService = new ImportService({ tasks, dayPlans, settings, dayContexts });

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
    notifier,
    reviewNode,
    stale,
    stats,
    exportService,
    importService,
    schedule,
  };
}

export type Harness = ReturnType<typeof createHarness>;
