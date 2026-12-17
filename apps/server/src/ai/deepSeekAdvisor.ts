import { generateObject } from 'ai';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { z } from 'zod';
import {
  NotImplementedError,
  type AiAdvisor,
  type DayContext,
  type HistorySummary,
  type RhythmHint,
  type DrawSuggestion,
  type Settings,
  type Task,
  type TaskIntent,
  type TaskRef,
  type TodayEntry,
} from '@elastic-reminder/domain';
import {
  toDrawSuggestions,
  buildDrawPrompt,
  buildParsePrompt,
  toPromptCandidate,
  toTaskIntents,
  type PromptCandidate,
  type RawIntent,
  type RawSuggestion,
} from './suggestionMap.js';

const suggestionSchema = z.object({
  suggestions: z.array(
    z.object({
      taskId: z.string().min(1),
      reason: z.string().default(''),
      slot: z.object({ start: z.string(), end: z.string() }).nullable().default(null),
    }),
  ),
});

const intentSchema = z.object({
  intents: z.array(
    z.object({
      action: z.string(),
      taskId: z.string().nullable().default(null),
      title: z.string().nullable().default(null),
      requiresConfirmation: z.boolean().default(false),
      kind: z.string().nullable().optional(),
      weight: z.string().nullable().optional(),
      tags: z.array(z.string()).nullable().optional(),
      cycle: z.string().nullable().optional(),
      estimatedMinutes: z.number().nullable().optional(),
    }),
  ),
});

export interface DeepSeekAdvisorOptions {
  apiKey: string;
  model: string;
  baseURL?: string | null;
}

/** FR-17 / FR-70：DeepSeek 只做推荐，最终落库与名额分配仍在 DrawService。 */
export class DeepSeekAdvisor implements AiAdvisor {
  private readonly provider: ReturnType<typeof createDeepSeek>;
  private readonly model: string;

  constructor(options: DeepSeekAdvisorOptions) {
    this.provider = createDeepSeek(
      options.baseURL ? { apiKey: options.apiKey, baseURL: options.baseURL } : { apiKey: options.apiKey },
    );
    this.model = options.model;
  }

  async recommendDraw(input: {
    date: string;
    candidates: Task[];
    context: DayContext;
    settings: Settings;
  }): Promise<DrawSuggestion[]> {
    return this.recommendFromCandidates({
      date: input.date,
      candidates: input.candidates.map(toPromptCandidate),
      context: input.context,
      count: Math.max(input.settings.drawCountMin, 1),
      scheduling: input.settings,
      now: new Date(),
    });
  }

  /**
   * 无状态建议：只吃提示词需要的候选字段，不读写任务库。
   * 手机端把本地候选发过来，服务端只负责问模型。
   */
  async recommendFromCandidates(input: {
    date: string;
    candidates: readonly PromptCandidate[];
    context: DayContext;
    count: number;
    history?: HistorySummary | null;
    rhythm?: readonly RhythmHint[] | null;
    scheduling?: Settings;
    now?: Date;
  }): Promise<DrawSuggestion[]> {
    const result = await generateObject({
      model: this.provider(this.model),
      schema: suggestionSchema,
      prompt: buildDrawPrompt({
        date: input.date,
        candidates: input.candidates,
        context: input.context,
        count: input.count,
        history: input.history,
        rhythm: input.rhythm,
        scheduling: input.scheduling,
        now: input.now,
      }),
      // 护栏：generateObject 不接受 timeout 选项，用 AbortSignal 卡 30 秒总预算
      // （含一次重试）；超时或失败由调用方退回规则抽取。
      abortSignal: AbortSignal.timeout(30_000),
      maxRetries: 1,
    });
    return toDrawSuggestions(
      result.object.suggestions as RawSuggestion[],
      input.candidates.map((candidate) => candidate.id),
      input.count,
    );
  }

  async scheduleSlots(_input: { date: string; entries: TodayEntry[]; tasks: Task[]; context: DayContext }): Promise<DrawSuggestion[]> {
    throw new NotImplementedError('FR-73 的 AI 时段排布（当前由规则排布，建议时段随抽取推荐给出）');
  }

  /** FR-75：把一句话解析成意图；输出先过 toTaskIntents 校验再返回。 */
  async parseInstruction(input: { text: string; tasks: readonly TaskRef[] }): Promise<TaskIntent[]> {
    const result = await generateObject({
      model: this.provider(this.model),
      schema: intentSchema,
      prompt: buildParsePrompt({ text: input.text, tasks: input.tasks }),
      abortSignal: AbortSignal.timeout(30_000),
      maxRetries: 1,
    });
    return toTaskIntents(
      result.object.intents as RawIntent[],
      input.tasks.map((task) => task.id),
    );
  }
}
