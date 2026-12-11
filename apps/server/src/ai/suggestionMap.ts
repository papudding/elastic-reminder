import type { DayContext, DrawSuggestion, Task, TaskWeight, TimeSlot } from '@elastic-reminder/domain';

export interface RawSuggestion {
  taskId: string;
  reason?: string;
  slot?: { start: string; end: string } | null;
}

export interface PromptCandidate {
  id: string;
  title: string;
  weight: TaskWeight;
  tags: string[];
  estimatedMinutes: number | null;
  progress: number;
}

/** 只把提示词需要的字段发给模型，任务备注等不外传。 */
export function toPromptCandidate(task: Task): PromptCandidate {
  return {
    id: task.id,
    title: task.title,
    weight: task.weight,
    tags: task.tags,
    estimatedMinutes: task.estimatedMinutes,
    progress: task.progress,
  };
}

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isTimeSlot(slot: RawSuggestion['slot']): slot is TimeSlot {
  return (
    typeof slot === 'object' &&
    slot !== null &&
    HHMM_PATTERN.test(slot.start) &&
    HHMM_PATTERN.test(slot.end)
  );
}

/** FR-72：模型输出先过一遍校验——候选外的 id 丢掉、重复丢掉、超名额截断。 */
export function toDrawSuggestions(
  raw: readonly RawSuggestion[],
  candidateIds: readonly string[],
  count: number,
): DrawSuggestion[] {
  const allowed = new Set(candidateIds);
  const seen = new Set<string>();
  const suggestions: DrawSuggestion[] = [];
  for (const item of raw) {
    if (!allowed.has(item.taskId) || seen.has(item.taskId)) {
      continue;
    }
    if (suggestions.length >= count) {
      break;
    }
    seen.add(item.taskId);
    suggestions.push({
      taskId: item.taskId,
      reason: item.reason ?? '',
      recommendedSlot: isTimeSlot(item.slot) ? { start: item.slot.start, end: item.slot.end } : null,
    });
  }
  return suggestions;
}

/** FR-70：把候选与当天约束喂给模型，明确要求只推荐已有 id。 */
export function buildDrawPrompt(input: {
  date: string;
  candidates: readonly PromptCandidate[];
  context: DayContext;
  count: number;
}): string {
  const busy =
    input.context.busyBlocks.length === 0
      ? '无'
      : input.context.busyBlocks.map((block) => `${block.start}–${block.end}`).join('、');
  const lines = input.candidates.map(
    (candidate) =>
      `- id=${candidate.id} 「${candidate.title}」 轻重=${candidate.weight}` +
      ` 标签=${candidate.tags.length > 0 ? candidate.tags.join('/') : '无'}` +
      ` 预估=${candidate.estimatedMinutes ?? '未填'}分钟 进度=${candidate.progress}%`,
  );
  return [
    `你是弹性任务清单的抽取助手。日期 ${input.date}，日类型 ${input.context.dayType}。`,
    `当天忙碌时段：${busy}。`,
    `请从下面候选里挑出最适合今天的 ${input.count} 条，兼顾轻重与标签多样性，` +
      '碎片时间优先轻量任务，需要专注的任务放在较长的空闲段。',
    '只能推荐下面列出的 id，不要发明任务。每条给一句简短中文理由；' +
      '能为某条安排时段时给 slot（HH:mm，必须落在空闲段内），否则 slot 置 null。',
    '候选：',
    ...lines,
  ].join('\n');
}