import type { DayContext, Settings, Task, TimeSlot, TodayEntry } from '../model/index.js';

export interface DrawSuggestion {
  taskId: string;
  reason: string;
  recommendedSlot: TimeSlot | null;
}

export interface TaskIntent {
  action: 'create' | 'update' | 'delete';
  taskId: string | null;
  title: string | null;
  /** 删除类指令必须由用户二次确认后才落库（FR-75 / FR-112）。 */
  requiresConfirmation: boolean;
}

/** P1：AI 只给建议，落库与最终决定权留在用户侧。 */
export interface AiAdvisor {
  recommendDraw(input: {
    date: string;
    candidates: Task[];
    context: DayContext;
    settings: Settings;
  }): Promise<DrawSuggestion[]>;

  scheduleSlots(input: {
    date: string;
    entries: TodayEntry[];
    tasks: Task[];
    context: DayContext;
  }): Promise<DrawSuggestion[]>;

  parseInstruction(text: string): Promise<TaskIntent[]>;
}
