import type {
  DayContext,
  DrawSuggestion,
  HistorySummary,
  RhythmHint,
  Settings,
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
    scheduling?: Settings;
    now?: Date;
  }): Promise<DrawSuggestion[]>;

  parseInstruction(input: { text: string; tasks: readonly TaskRef[] }): Promise<TaskIntent[]>;
}

/**
 * 取顾问：只用服务端的 DEEPSEEK_API_KEY，页面不能再带 key 过来。
 * key 只在服务端进程内存与日志之外，不落盘、不写日志。
 */
export type AdvisorResolver = () => DrawAdvisor | undefined;
