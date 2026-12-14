import type { CreateTaskInput, Task, TaskWeight, UpdateTaskInput } from '@elastic-reminder/domain';

/** 表单里的原始值；空串表示「没填」，提交前统一转成 null。 */
export interface TaskDraft {
  title: string;
  tags: string[];
  weight: TaskWeight;
  note: string;
  url: string;
  dueDate: string;
  dueTime: string;
  estimate: string;
}

export function emptyTaskDraft(): TaskDraft {
  return {
    title: '',
    tags: [],
    weight: 'medium',
    note: '',
    url: '',
    dueDate: '',
    dueTime: '',
    estimate: '',
  };
}

/** 卡片进入编辑时回填；null 统一显示为空串。 */
export function taskToDraft(task: Task): TaskDraft {
  return {
    title: task.title,
    tags: [...task.tags],
    weight: task.weight,
    note: task.note,
    url: task.url ?? '',
    dueDate: task.dueDate ?? '',
    dueTime: task.dueTime ?? '',
    estimate: task.estimatedMinutes?.toString() ?? '',
  };
}

function optionalText(value: string): string {
  return value.trim();
}

function optionalNumber(value: string): number | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : Number(trimmed);
}

/** 没选日期时时间没有意义，一起丢掉，免得服务端报「约期时间需要先选日期」。 */
function optionalDueTime(draft: TaskDraft): string | null {
  return draft.dueDate !== '' && draft.dueTime !== '' ? draft.dueTime : null;
}

function draftFields(draft: TaskDraft): {
  title: string;
  tags: string[];
  weight: TaskWeight;
  note: string;
  url: string | null;
  estimatedMinutes: number | null;
  dueDate: string | null;
  dueTime: string | null;
} {
  return {
    title: optionalText(draft.title),
    tags: [...draft.tags],
    weight: draft.weight,
    note: optionalText(draft.note),
    url: draft.url.trim() === '' ? null : draft.url.trim(),
    estimatedMinutes: optionalNumber(draft.estimate),
    dueDate: draft.dueDate === '' ? null : draft.dueDate,
    dueTime: optionalDueTime(draft),
  };
}

export function draftToCreateTaskInput(draft: TaskDraft): CreateTaskInput {
  return {
    ...draftFields(draft),
    kind: 'flexible',
  };
}

export function draftToUpdateTaskInput(draft: TaskDraft): UpdateTaskInput {
  return draftFields(draft);
}
