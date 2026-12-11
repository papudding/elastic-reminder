import {
  NotImplementedError,
  type AiAdvisor,
  type DayContext,
  type DrawSuggestion,
  type Settings,
  type Task,
  type TaskIntent,
  type TaskRef,
  type TodayEntry,
} from '@elastic-reminder/domain';
import { readAiConfig } from '../app/aiConfig';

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

export interface HttpAdvisorOptions {
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

/**
 * FR-17 / FR-70：手机端把本地候选发给服务端问模型，服务端不存任务。
 * 任何失败都抛错，由 DrawService 退回规则抽取。
 */
export class HttpAdvisor implements AiAdvisor {
  private readonly fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  private readonly timeoutMs: number;

  constructor(options: HttpAdvisorOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async recommendDraw(input: {
    date: string;
    candidates: Task[];
    context: DayContext;
    settings: Settings;
  }): Promise<DrawSuggestion[]> {
    const { apiBase, token } = readAiConfig();
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token !== '') {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await this.fetchImpl(`${apiBase}/api/advisor/draw`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        date: input.date,
        count: Math.max(input.settings.drawCountMin, 1),
        dayType: input.context.dayType,
        busyBlocks: input.context.busyBlocks,
        candidates: input.candidates.map((task) => ({
          id: task.id,
          title: task.title,
          weight: task.weight,
          tags: task.tags,
          estimatedMinutes: task.estimatedMinutes,
          progress: task.progress,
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

  async scheduleSlots(_input?: {
    date: string;
    entries: TodayEntry[];
    tasks: Task[];
    context: DayContext;
  }): Promise<DrawSuggestion[]> {
    throw new NotImplementedError('FR-73 的 AI 时段排布（当前由规则排布）');
  }

  async parseInstruction(input: { text: string; tasks: readonly TaskRef[] }): Promise<TaskIntent[]> {
    const { apiBase, token } = readAiConfig();
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token !== '') {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await this.fetchImpl(`${apiBase}/api/advisor/parse`, {
      method: 'POST',
      headers,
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
