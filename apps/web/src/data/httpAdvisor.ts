import {
  historyWindow,
  NotImplementedError,
  summarizeHistory,
  summarizeRhythm,
  type AiAdvisor,
  type DayContext,
  type DayPlanRepository,
  type DrawSuggestion,
  type HistorySummary,
  type RhythmHint,
  type Settings,
  type Task,
  type TaskIntent,
  type TaskRef,
  type TaskRepository,
  type TodayEntry,
} from '@elastic-reminder/domain';
import { readAiConfig, type AiConfig } from '../app/aiConfig';
import { localDate } from '../app/format';

const DEFAULT_TIMEOUT_MS = 15_000;

/** 优先把服务端的错误文案给用户，不是 JSON 时退回状态码。 */
async function failure(response: Response): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string' && body.error !== '') {
      return new Error(body.error);
    }
  } catch {
    // 响应体不是 JSON，保留状态码
  }
  return new Error(`AI 服务返回 ${response.status}`);
}

export interface AdvisorStatus {
  configured: boolean;
  model: string;
  engine: string;
}

/** 问服务端配没配 DEEPSEEK_API_KEY：页面不再接受 key 输入，只显示状态。 */
export async function fetchAdvisorStatus(fetchImpl: typeof fetch = fetch): Promise<AdvisorStatus> {
  const { apiBase } = readAiConfig();
  const response = await fetchImpl(`${apiBase}/api/advisor/status`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${String(response.status)}`);
  }
  return (await response.json()) as AdvisorStatus;
}

export interface HttpAdvisorOptions {
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  /** 便于测试注入本机配置。 */
  config?: () => AiConfig;
  /** 给了仓储就一并算近期完成情况（FR-70）；缺省则不带。 */
  dayPlans?: DayPlanRepository;
  tasks?: TaskRepository;
}

/**
 * FR-17 / FR-70：手机端把本地候选发给服务端问模型，服务端不存任务。
 * 任何失败都抛错，由 DrawService 退回规则抽取。
 */
export class HttpAdvisor implements AiAdvisor {
  private readonly fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  private readonly timeoutMs: number;
  private readonly dayPlans: DayPlanRepository | undefined;
  private readonly tasks: TaskRepository | undefined;
  private readonly readConfig: () => AiConfig;

  constructor(options: HttpAdvisorOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.dayPlans = options.dayPlans;
    this.tasks = options.tasks;
    this.readConfig = options.config ?? readAiConfig;
  }

  private headers(): Record<string, string> {
    const { token } = this.readConfig();
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token !== '') {
      headers.authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private async history(date: string): Promise<HistorySummary | null> {
    if (this.dayPlans === undefined || this.tasks === undefined) {
      return null;
    }
    const { from, to } = historyWindow(date);
    const [plans, tasks] = await Promise.all([this.dayPlans.listRange(from, to), this.tasks.list()]);
    return summarizeHistory(plans, tasks, from, to);
  }

  private async rhythm(date: string): Promise<RhythmHint[]> {
    if (this.dayPlans === undefined || this.tasks === undefined) {
      return [];
    }
    const [plans, tasks] = await Promise.all([
      this.dayPlans.listRange('0000-01-01', date),
      this.tasks.list(),
    ]);
    return summarizeRhythm(plans, tasks, { today: date });
  }

  async recommendDraw(input: {
    date: string;
    candidates: Task[];
    context: DayContext;
    settings: Settings;
  }): Promise<DrawSuggestion[]> {
    const { apiBase } = this.readConfig();
    const response = await this.fetchImpl(`${apiBase}/api/advisor/draw`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        date: input.date,
        count: Math.max(input.settings.drawCountMin, 1),
        dayType: input.context.dayType,
        busyBlocks: input.context.busyBlocks,
        history: await this.history(input.date),
        rhythm: await this.rhythm(input.date),
        candidates: input.candidates.map((task) => ({
          id: task.id,
          title: task.title,
          weight: task.weight,
          tags: task.tags,
          estimatedMinutes: task.estimatedMinutes,
          progress: task.progress,
          // FR-70：今天被换掉过的候选标出来，提示词里点名别再推荐。
          rejectedToday:
            task.lastRejectedAt !== null && localDate(new Date(task.lastRejectedAt)) === input.date,
        })),
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      throw await failure(response);
    }
    const payload = (await response.json()) as { suggestions: DrawSuggestion[] };
    return payload.suggestions;
  }

  /** 用一次最小的解析请求验证配置是否可用，失败时抛带原因的错。 */
  async ping(): Promise<boolean> {
    const { apiBase } = this.readConfig();
    const response = await this.fetchImpl(`${apiBase}/api/advisor/parse`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ text: '连接测试', tasks: [] }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      throw await failure(response);
    }
    return true;
  }

  async scheduleSlots(_input?: {
    date: string;
    entries: TodayEntry[];
    tasks: Task[];
    context: DayContext;
  }): Promise<DrawSuggestion[]> {
    throw new NotImplementedError('FR-73 的 AI 时段排布（当前由规则排布）');
  }

  async parseInstruction(input: { text: string; tasks: readonly TaskRef[] }): Promise<TaskIntent[]> {
    const { apiBase } = this.readConfig();
    const response = await this.fetchImpl(`${apiBase}/api/advisor/parse`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        text: input.text,
        tasks: input.tasks.map((task) => ({
          id: task.id,
          title: task.title,
          kind: task.kind,
          status: task.status,
        })),
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      throw await failure(response);
    }
    const payload = (await response.json()) as { intents: TaskIntent[] };
    return payload.intents;
  }
}
