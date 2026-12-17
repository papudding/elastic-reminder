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
import { createChatActions } from './chat/actions.js';
import { ChatService } from './chat/chatService.js';
import { AdminService } from './admin/adminService.js';
import type { AdvisorResolver } from './advisor.js';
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
  /** 取顾问：只用服务端 DEEPSEEK_API_KEY。 */
  resolveAdvisor: AdvisorResolver;
  /** 未配置 DEEPSEEK_API_KEY 时为 undefined，抽取一律走规则。 */
  advisor: DeepSeekAdvisor | undefined;
  /** 对话式操控；同样依赖 DEEPSEEK_API_KEY。 */
  chat: ChatService | undefined;
  /** 运维面板：状态、日志、.env、重启。 */
  admin: AdminService;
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

/** 进程启动时间：面板显示运行时长用。 */
const startedAt = new Date();

export function createContainer(
  dbPath: string,
  options: {
    reminders?: AppleScriptReminderService;
    resolveAdvisor?: AdvisorResolver;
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
  const advisor: DeepSeekAdvisor | undefined =
    config.deepseek.apiKey === null
      ? undefined
      : new DeepSeekAdvisor({
          apiKey: config.deepseek.apiKey,
          model: config.deepseek.model,
          baseURL: config.deepseek.baseURL,
        });
  const resolveAdvisor: AdvisorResolver = options.resolveAdvisor ?? (() => advisor);
  const schedule = new ScheduleService({
    dayPlans: repositories.dayPlans,
    dayContexts: repositories.dayContexts,
    tasks: repositories.tasks,
    settings: repositories.settings,
    clock: systemClock,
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
    schedule,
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

  const container: ServerContainer = {
    db,
    acks,
    reminders,
    resolveAdvisor,
    advisor,
    chat: undefined,
    admin: new AdminService({
      db,
      dbPath: config.dbPath,
      envFile: config.envFile,
      startedAt: startedAt,
    }),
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
      schedule,
    },
  };

  // 工具要能读回自己所在的服务，所以等容器拼好再挂。
  if (config.deepseek.apiKey !== null) {
    container.chat = new ChatService({
      actions: createChatActions(container),
      model: {
        apiKey: config.deepseek.apiKey,
        model: config.deepseek.model,
        baseURL: config.deepseek.baseURL,
      },
    });
  }

  return container;
}
