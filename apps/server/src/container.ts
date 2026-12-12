import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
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
  type Clock,
  type DayContextRepository,
  type DayPlanRepository,
  type IdGenerator,
  type Notifier,
  type RandomSource,
  type SettingsRepository,
  type TaskRepository,
} from '@elastic-reminder/domain';
import { openDatabase } from './db/database.js';
import { createSqliteAckStore, type AckStore } from './ack/store.js';
import { config } from './config.js';
import { DeepSeekAdvisor } from './ai/deepSeekAdvisor.js';
import type { AdvisorResolver, DrawAdvisor } from './advisor.js';
import { AppleScriptReminderService } from './reminders/appleScriptReminders.js';
import {
  SqliteDayContextRepository,
  SqliteDayPlanRepository,
  SqliteSettingsRepository,
  SqliteTaskRepository,
} from './repositories/index.js';

const systemClock: Clock = { now: () => new Date() };
const uuidGenerator: IdGenerator = { next: () => randomUUID() };
const systemRandom: RandomSource = { next: () => Math.random() };
const consoleNotifier: Notifier = {
  notify: async (notification) => {
    console.log(`[review ${notification.node ?? '-'}] ${notification.body}`);
  },
};

export interface ServerContainer {
  db: DatabaseSync;
  /** 固定项到点提醒的确认账本。 */
  acks: AckStore;
  /** FR-100：抽成今日项时往系统提醒事项推一条；默认关闭。 */
  reminders: AppleScriptReminderService;
  /** 页面可带 DeepSeek key：按 key 取顾问，服务端不落盘。 */
  resolveAdvisor: AdvisorResolver;
  /** 未配置 DEEPSEEK_API_KEY 时为 undefined，抽取一律走规则。 */
  advisor: DeepSeekAdvisor | undefined;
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
    reviewNode: ReviewNodeService;
    stale: StaleGovernanceService;
    stats: StatsService;
    exportService: ExportService;
    importService: ImportService;
    schedule: ScheduleService;
  };
}

export function createContainer(
  dbPath: string,
  options: {
    reminders?: AppleScriptReminderService;
    resolveAdvisor?: AdvisorResolver;
    newAdvisor?: (apiKey: string) => DrawAdvisor;
    /** 节点轻通知的去处；默认只打日志，index.ts 会换成 Bark。 */
    notifier?: Notifier;
  } = {},
): ServerContainer {
  const db = openDatabase(dbPath);
  const acks = createSqliteAckStore(db);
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
  const cache = new Map<string, DrawAdvisor>();
  const defaultBuild = (apiKey: string): DrawAdvisor =>
    new DeepSeekAdvisor({ apiKey, model: config.deepseek.model, baseURL: config.deepseek.baseURL });
  const build = options.newAdvisor ?? defaultBuild;
  const resolveAdvisor: AdvisorResolver =
    options.resolveAdvisor ??
    ((apiKey: string | null): DrawAdvisor | undefined => {
      const key = apiKey ?? config.deepseek.apiKey;
      if (key === null) {
        return undefined;
      }
      const cached = cache.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const created = build(key);
      cache.set(key, created);
      return created;
    });
  const advisor: DeepSeekAdvisor | undefined =
    config.deepseek.apiKey === null ? undefined : new DeepSeekAdvisor({
        apiKey: config.deepseek.apiKey,
        model: config.deepseek.model,
        baseURL: config.deepseek.baseURL,
      });
  const draw = new DrawService({
    tasks: repositories.tasks,
    dayPlans: repositories.dayPlans,
    dayContexts: repositories.dayContexts,
    settings: repositories.settings,
    clock: systemClock,
    ids: uuidGenerator,
    random: systemRandom,
    advisor,
  });
  const routines = new RoutineService({
    taskPool,
    tasks: repositories.tasks,
    dayPlans: repositories.dayPlans,
    dayContexts: repositories.dayContexts,
    clock: systemClock,
    ids: uuidGenerator,
  });

  const dailyFlow = new DailyFlowService({ today, draw, routines });
  const stale = new StaleGovernanceService({
    tasks: repositories.tasks,
    settings: repositories.settings,
    clock: systemClock,
  });
  const stats = new StatsService({
    dayPlans: repositories.dayPlans,
    tasks: repositories.tasks,
    settings: repositories.settings,
    stale,
  });

  const reminders = options.reminders ?? new AppleScriptReminderService({ enabled: config.systemReminders });

  return {
    db,
    acks,
    reminders,
    resolveAdvisor,
    advisor,
    repositories,
    services: {
      taskPool,
      today,
      draw,
      routines,
      dayContext: new DayContextService({ dayContexts: repositories.dayContexts, ids: uuidGenerator }),
      settings: new SettingsService({ settings: repositories.settings }),
      dailyFlow,
      reviewNode: new ReviewNodeService({
        dailyFlow,
        today,
        draw,
        routines,
        settings: repositories.settings,
        notifier: options.notifier ?? consoleNotifier,
      }),
      stale,
      stats,
      importService: new ImportService({
        tasks: repositories.tasks,
        dayPlans: repositories.dayPlans,
        settings: repositories.settings,
        dayContexts: repositories.dayContexts,
      }),
      exportService: new ExportService({
        tasks: repositories.tasks,
        dayPlans: repositories.dayPlans,
        settings: repositories.settings,
        dayContexts: repositories.dayContexts,
        clock: systemClock,
      }),
      schedule: new ScheduleService({
        dayPlans: repositories.dayPlans,
        dayContexts: repositories.dayContexts,
        tasks: repositories.tasks,
      }),
    },
  };
}
