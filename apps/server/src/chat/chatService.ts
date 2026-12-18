import { createDeepSeek } from '@ai-sdk/deepseek';
import { generateText, stepCountIs, tool, type ToolSet } from 'ai';
import type { ChatAction } from './actions.js';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatDone {
  name: string;
  summary: string;
}

export interface ChatReply {
  reply: string;
  actions: ChatDone[];
}

/** 便于测试替换：真正跑模型的那一步。 */
export type ChatGenerator = (input: {
  system: string;
  messages: ChatMessage[];
  tools: ToolSet;
}) => Promise<{ text: string }>;

export interface ChatServiceOptions {
  actions: Record<string, ChatAction>;
  /** 没配 key 时为 undefined，聊天整个关掉。 */
  model?: {
    apiKey: string;
    model: string;
    baseURL?: string | null;
  };
  /** 测试注入；缺省走 DeepSeek。 */
  generate?: ChatGenerator;
  now?: () => Date;
}

const MAX_STEPS = 6;

/** 工具执行失败不掀桌子：把错误变成模型能看到的一句结果。 */
function safe(tools: Record<string, ChatAction>, done: ChatDone[]): ToolSet {
  const result: ToolSet = {};
  for (const action of Object.values(tools)) {
    result[action.name] = tool({
      description: action.description,
      inputSchema: action.inputSchema,
      execute: async (input) => {
        try {
          const outcome = await action.execute(input);
          done.push({ name: action.name, summary: outcome.summary });
          return { ok: true, summary: outcome.summary, data: outcome.data ?? null };
        } catch (error) {
          const message = error instanceof Error ? error.message : '未知错误';
          return { ok: false, error: message };
        }
      },
    });
  }
  return result;
}

export class ChatService {
  private readonly actions: Record<string, ChatAction>;
  private readonly generate: ChatGenerator;
  private readonly now: () => Date;

  constructor(options: ChatServiceOptions) {
    this.actions = options.actions;
    this.now = options.now ?? (() => new Date());
    this.generate = options.generate ?? this.deepSeekGenerator(options.model);
  }

  private deepSeekGenerator(model: ChatServiceOptions['model']): ChatGenerator {
    const provider =
      model === undefined
        ? undefined
        : createDeepSeek(
            model.baseURL !== null && model.baseURL !== undefined
              ? { apiKey: model.apiKey, baseURL: model.baseURL }
              : { apiKey: model.apiKey },
          );

    return async ({ system, messages, tools }) => {
      if (provider === undefined || model === undefined) {
        throw new Error('服务端没有配置 DEEPSEEK_API_KEY，聊天用不了');
      }
      const result = await generateText({
        model: provider(model.model),
        system,
        messages,
        tools,
        stopWhen: stepCountIs(MAX_STEPS),
        abortSignal: AbortSignal.timeout(45_000),
      });
      return { text: result.text };
    };
  }

  async ask(messages: ChatMessage[]): Promise<ChatReply> {
    const done: ChatDone[] = [];
    const { text } = await this.generate({
      system: this.systemPrompt(),
      messages: messages.slice(-12),
      tools: safe(this.actions, done),
    });
    return {
      reply: text.trim() === '' ? '没有生成回复，再试一次？' : text.trim(),
      actions: done,
    };
  }

  private systemPrompt(): string {
    const date = this.now();
    const iso = `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`;
    return [
      '你是「弹性任务清单」这个单用户待办 App 里的助手，用中文和用户对话，帮他用最短的话把事办了。',
      `今天是 ${iso}。`,
      '能做的事都在工具里：看今日清单、看任务库、加任务（可带标签）、改任务（含标签、备注/链接/约期）、改进度、完成、放回库、换一条、改时段、建/改固定项（周期、周几、固定时间、分类、备注、链接）、跳过或降级固定项、抽一条、改某天设定、加/看/改/删日程段（可指定日期）、归档/恢复、删任务、拆子任务、加/勾子任务、收工、撤销打卡、读写设置、看统计。',
      '规则：',
      '1. 需要任务 id 时，先调用 today_list 或 pool_list 查，不要凭空编 id。',
      '2. 用户说法含糊（比如「那条」），先查再猜；猜不准就直接问一句。',
      '3. 删任务、删日程、收工（day_close）都是破坏性动作：先复述影响（标题/时间段/还剩几条没做完）、等用户明确同意，再带 confirm=true。',
      '4. 删日程段必须先复述时间段和标题、等用户明确同意，再带 confirm=true 调用 schedule_delete。',
      '5. 一次能做完就做完再回答；回答控制在两句话内，不要列长清单，不要用表格。',
      '6. 不要暴露工具名、id、内部实现细节，只说人话。',
      '7. 用户要给别的日子加日程段（忙碌时段）时，直接带上那个日期加，不用等到当天，也不要改建成固定项。',
    ].join('\n');
  }
}
