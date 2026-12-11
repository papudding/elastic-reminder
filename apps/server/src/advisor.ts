import type {
  DayContext,
  DrawSuggestion,
  HistorySummary,
  RhythmHint,
  TaskIntent,
  TaskRef,
} from '@elastic-reminder/domain';
import type { PromptCandidate } from './ai/suggestionMap.js';

/** AI 顾问对外提供的最小能力，便于按 key 切换实例与测试注入。 */
export interface DrawAdvisor {
  recommendFromCandidates(input: {
    date: string;
    candidates: readonly PromptCandidate[];
    context: DayContext;
    count: number;
    history?: HistorySummary | null;
    rhythm?: readonly RhythmHint[] | null;
  }): Promise<DrawSuggestion[]>;

  parseInstruction(input: { text: string; tasks: readonly TaskRef[] }): Promise<TaskIntent[]>;
}

/**
 * 按 key 取顾问：页面带来的 key 优先，其次服务端的 DEEPSEEK_API_KEY。
 * key 只在内存里用，不落盘、不写日志。
 */
export type AdvisorResolver = (apiKey: string | null) => DrawAdvisor | undefined;
