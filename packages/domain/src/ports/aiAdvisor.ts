import type {
  Cycle,
  DayContext,
  Settings,
  Task,
  TaskKind,
  TaskStatus,
  TaskWeight,
  TimeSlot,
  TodayEntry,
} from '../model/index.js';

export interface DrawSuggestion {
  taskId: string;
  reason: string;
  recommendedSlot: TimeSlot | null;
}

/** 解析指令时只需要任务的身份与标题，不外传备注等字段。 */
export interface TaskRef {
  id: string;
  title: string;
  kind: TaskKind;
  status: TaskStatus;
}

export interface TaskIntent {
  action: 'create' | 'update' | 'delete';
  taskId: string | null;
  title: string | null;
  /** 删除类指令必须由用户二次确认后才落库（FR-75 / FR-112）。 */
  requiresConfirmation: boolean;
  kind?: TaskKind;
  weight?: TaskWeight;
  tags?: string[];
  cycle?: Cycle | null;
  /** FR-75：每周固定项的周几，0 = 周日。 */
  cycleWeekday?: number | null;
  estimatedMinutes?: number | null;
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

  /** FR-75：把一句话解析成任务意图；tasks 用于定位「把那本厚书删了」这类指代。 */
  parseInstruction(input: { text: string; tasks: readonly TaskRef[] }): Promise<TaskIntent[]>;
}
