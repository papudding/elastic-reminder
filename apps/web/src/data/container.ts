import {
  type AiAdvisor,
  type DrawOptions,
  type DrawResult,
  type DrawSuggestion,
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
import { createHttpClient, type HttpRequest } from './httpClient';
import {
  HttpDayContextRepository,
  HttpDayPlanRepository,
  HttpSettingsRepository,
  HttpTaskRepository,
} from './httpRepositories';
import { migrateLegacyData } from './migrateLegacy';
import { HttpAdvisor } from './httpAdvisor';
import { createAckClient, type AckClient } from './ackClient';
import { createChatClient, type ChatClient } from './chatClient';
import { createSilentNotifier } from './notifier';

const systemClock: Clock = { now: () => new Date() };
const systemRandom: RandomSource = { next: () => Math.random() };

/**
 * 本地数据的多步写入不是原子的；界面操作与回顾节点定时器并发时，
 * 先后读到的旧计划会互相覆盖。容器出口统一排队串行执行，内部依赖保持原对象避免死锁。
 */
/** 只读方法：它们不改数据，彼此可以并发，排队只会白等往返。 */
const READ_METHODS: Record<string, readonly string[]> = {
  taskPool: ['listPool', 'getTask'],
  today: ['getToday'],
  settings: ['getSettings'],
  dayContext: ['getContext'],
  stats: ['weeklyCompletion', 'poolHealth'],
  schedule: ['biasFor'],
  stale: ['listRemindCandidates', 'inspect'],
  routines: ['listRoutines', 'skipCounts'],
  draw: ['listCandidates', 'prepareAiInput'],
  exportService: ['exportAll'],
  naturalLanguage: ['interpret'],
};

function createSerializer() {
  let writeTail: Promise<unknown> = Promise.resolve();
  const enqueue = <R>(run: () => Promise<R>): Promise<R> => {
    const result = writeTail.then(run);
    writeTail = result.catch(() => undefined);
    return result;
  };
  // 读等一下正在进行的写就够了；读和读之间不再互相排队。
  const read = <R>(run: () => Promise<R>): Promise<R> => writeTail.then(run);
  const serialize = <T extends object>(service: T, readMethods: readonly string[] = []): T =>
    new Proxy(service, {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') {
          return value;
        }
        const call = (...args: unknown[]) =>
          (value as (...params: unknown[]) => Promise<unknown>).apply(target, args);
        return readMethods.includes(String(prop)) ? (...args: unknown[]) => read(() => call(...args)) : (...args: unknown[]) => enqueue(() => call(...args));
      },
    });
  return { serialize, enqueue };
}

/**
 * AI 问模型最长 15 秒，放在串行队列里会把界面其他操作一起卡住。
 * 这里在队列外读输入、问模型，只把落库那一步排进队列；建议仍由 DrawService 按候选校验。
 */
function createDrawFacade(
  raw: DrawService,
  serialized: DrawService,
  advisor: AiAdvisor,
  enqueue: <R>(run: () => Promise<R>) => Promise<R>,
): DrawService {
  return new Proxy(serialized, {
    get(target, prop, receiver) {
      if (prop !== 'draw') {
        return Reflect.get(target, prop, receiver);
      }
      return async (date: string, options?: DrawOptions): Promise<DrawResult> => {
        const input = await raw.prepareAiInput(date);
        if (input.settings.drawEngine !== 'ai' || input.candidates.length === 0) {
          return enqueue(() => raw.draw(date, options));
        }
        let suggestions: DrawSuggestion[] = [];
        try {
          suggestions = await advisor.recommendDraw(input);
        } catch {
          // 问模型失败就传空建议，由 DrawService 退回规则，不再二次调用。
        }
        return enqueue(() => raw.draw(date, { ...options, suggestions }));
      };
    },
  });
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
  /** 固定项到点提醒的确认账本（服务端）。 */
  ack: AckClient;
  /** AI 对话：动作在服务端执行，页面只负责收发。 */
  chat: ChatClient;
}

/**
 * 数据放在服务端 SQLite 里，页面只做读写；这样关掉页面后回顾节点仍能在服务端跑。
 * 老的浏览器本地数据在首次启动时一次性搬过来（migrateLegacyData）。
 */
export interface ContainerOptions {
  /** 测试可注入内存实现；默认走同源 /api/repos。 */
  request?: HttpRequest;
  /** 测试与迁移本身都关掉，避免重复读旧库。 */
  migrate?: boolean;
}

export async function createContainer(options: ContainerOptions = {}): Promise<AppContainer> {
  const request = options.request ?? createHttpClient();
  if (options.migrate !== false) {
    await migrateLegacyData(request);
  }
  const tasks = new HttpTaskRepository(request);
  const dayPlans = new HttpDayPlanRepository(request);
  const dayContexts = new HttpDayContextRepository(request);
  const settings = new HttpSettingsRepository(request);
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
    notifier: createSilentNotifier(),
  });
  const stale = new StaleGovernanceService({ tasks, settings, clock });
  const stats = new StatsService({ dayPlans, tasks, settings, stale });
  const exportService = new ExportService({ tasks, dayPlans, settings, dayContexts, clock });
  const importService = new ImportService({ tasks, dayPlans, settings, dayContexts });
  const schedule = new ScheduleService({ dayPlans, dayContexts, tasks });
  const naturalLanguage = new NaturalLanguageService({ taskPool, advisor });

  const { serialize, enqueue } = createSerializer();
  return {
    taskPool: serialize(taskPool, READ_METHODS.taskPool!),
    today: serialize(today, READ_METHODS.today!),
    draw: createDrawFacade(draw, serialize(draw, READ_METHODS.draw!), advisor, enqueue),
    routines: serialize(routines, READ_METHODS.routines!),
    dayContext: serialize(dayContext, READ_METHODS.dayContext!),
    settings: serialize(settingsService, READ_METHODS.settings!),
    dailyFlow: serialize(dailyFlow),
    reviewNode: serialize(reviewNode),
    stale: serialize(stale, READ_METHODS.stale!),
    stats: serialize(stats, READ_METHODS.stats!),
    exportService: serialize(exportService, READ_METHODS.exportService!),
    importService: serialize(importService),
    schedule: serialize(schedule, READ_METHODS.schedule!),
    naturalLanguage: serialize(naturalLanguage, READ_METHODS.naturalLanguage!),
    ack: createAckClient(),
    chat: createChatClient(),
  };
}
