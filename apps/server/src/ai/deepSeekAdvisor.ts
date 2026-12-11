import { generateObject } from 'ai';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { z } from 'zod';
import {
  NotImplementedError,
  type AiAdvisor,
  type DayContext,
  type DrawSuggestion,
  type Settings,
  type Task,
  type TaskIntent,
  type TodayEntry,
} from '@elastic-reminder/domain';
import { toDrawSuggestions, buildDrawPrompt, type RawSuggestion } from './suggestionMap.js';

const suggestionSchema = z.object({
  suggestions: z.array(
    z.object({
      taskId: z.string().min(1),
      reason: z.string().default(''),
      slot: z.object({ start: z.string(), end: z.string() }).nullable().default(null),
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
    const count = Math.max(input.settings.drawCountMin, 1);
    const result = await generateObject({
      model: this.provider(this.model),
      schema: suggestionSchema,
      prompt: buildDrawPrompt({
        date: input.date,
        candidates: input.candidates,
        context: input.context,
        count,
      }),
      // 护栏：generateObject 不接受 timeout 选项，用 AbortSignal 卡 15 秒总预算
      // （含一次重试）；超时或失败由 DrawService 退回规则抽取。
      abortSignal: AbortSignal.timeout(15_000),
      maxRetries: 1,
    });
    return toDrawSuggestions(
      result.object.suggestions as RawSuggestion[],
      input.candidates.map((candidate) => candidate.id),
      count,
    );
  }

  async scheduleSlots(_input: { date: string; entries: TodayEntry[]; tasks: Task[]; context: DayContext }): Promise<DrawSuggestion[]> {
    throw new NotImplementedError('FR-73 的 AI 时段排布（当前由规则排布，建议时段随抽取推荐给出）');
  }

  async parseInstruction(_text: string): Promise<TaskIntent[]> {
    throw new NotImplementedError('FR-75 解析自然语言指令');
  }
}