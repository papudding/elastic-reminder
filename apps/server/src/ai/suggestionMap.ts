import type {
  Cycle,
  DayContext,
  HistorySummary,
  RhythmHint,
  DrawSuggestion,
  Task,
  TaskIntent,
  TaskKind,
  TaskRef,
  TaskWeight,
  TimeSlot,
} from '@elastic-reminder/domain';
import {
  freeSchedulingWindows,
  schedulingWindow,
  type SchedulingSettings,
} from '@elastic-reminder/domain';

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
  /** FR-70：今天被「换一条 / 放回库里」换掉的候选，提示词里点名别再推荐。 */
  rejectedToday?: boolean;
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

const WEIGHT_LABEL: Record<TaskWeight, string> = { light: '轻量', medium: '中等', heavy: '硬骨头' };

function historyLines(history: HistorySummary): string[] {
  const byWeight = (Object.keys(WEIGHT_LABEL) as TaskWeight[])
    .map((weight) => `${WEIGHT_LABEL[weight]} ${history.byWeight[weight].drawn}/${history.byWeight[weight].completed}`)
    .join('，');
  const lines = [
    `近期完成情况（${history.from}～${history.to}）：抽取 ${history.drawnCount} 条，完成 ${history.completedCount} 条；` +
      `各轻重「抽取/完成」：${byWeight}。`,
  ];
  if (history.manualTitles.length > 0) {
    lines.push(`用户近期手动放进今日的任务：${history.manualTitles.map((title) => `「${title}」`).join('')}。`);
  }
  if (history.carryOverTitles.length > 0) {
    lines.push(`带进度回库、还没做完的任务：${history.carryOverTitles.map((title) => `「${title}」`).join('')}。`);
  }
  return lines;
}

function rhythmLines(rhythm: readonly RhythmHint[]): string[] {
  const items = rhythm
    .map(
      (hint) =>
        `${hint.weekdayLabel}${hint.periodLabel}的${hint.tagLabel}类任务抽 ${hint.drawn} 次只完成 ${hint.completed} 次`,
    )
    .join('；');
  return [`节奏提醒（历史统计）：${items}。这些时段尽量避开同类任务。`];
}

/** FR-70 / FR-71：把候选、当天约束、近期完成情况与节奏提醒喂给模型，只推荐已有 id。 */
export function buildDrawPrompt(input: {
  date: string;
  candidates: readonly PromptCandidate[];
  context: DayContext;
  count: number;
  history?: HistorySummary | null;
  rhythm?: readonly RhythmHint[] | null;
  /** 排布窗口与午休；给了才把可排空档写进提示词。 */
  scheduling?: SchedulingSettings;
  /** 当前时间；今天会用它把已经过去的空档去掉。 */
  now?: Date;
}): string {
  const now = input.now ?? new Date();
  const busy =
    input.context.busyBlocks.length === 0
      ? '无'
      : input.context.busyBlocks.map((block) => `${block.start}–${block.end}`).join('、');
  const scheduling = input.scheduling;
  const range = scheduling === undefined ? null : schedulingWindow(input.context.dayType, scheduling);
  const windows =
    scheduling === undefined
      ? null
      : freeSchedulingWindows({
          date: input.date,
          dayType: input.context.dayType,
          busyBlocks: input.context.busyBlocks,
          settings: scheduling,
          now,
        });
  const windowText =
    windows === null
      ? ''
      : windows.length === 0
        ? '没有空档'
        : windows.map((window) => `${window.start}–${window.end}`).join('、');
  const rejected = input.candidates
    .filter((candidate) => candidate.rejectedToday === true)
    .map((candidate) => `「${candidate.title}」`);
  const lines = input.candidates.map(
    (candidate) =>
      `- id=${candidate.id} 「${candidate.title}」 轻重=${candidate.weight}` +
      ` 标签=${candidate.tags.length > 0 ? candidate.tags.join('/') : '无'}` +
      ` 预估=${candidate.estimatedMinutes ?? '未填'}分钟 进度=${candidate.progress}%`,
  );
  return [
    `你是弹性任务清单的抽取助手。日期 ${input.date}，日类型 ${input.context.dayType}。`,
    `当天忙碌时段：${busy}。`,
    ...(windows === null || scheduling === undefined || range === null
      ? []
      : [
          `现在是 ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}；` +
            `当天能排的空档只有：${windowText}。`,
          `午休 ${scheduling.lunchStart}–${scheduling.lunchEnd}、排布窗口 ${range.start}–${range.end} 之外都不能安排。`,
        ]),
    ...(input.history === undefined || input.history === null ? [] : historyLines(input.history)),
    ...(input.rhythm === undefined || input.rhythm === null || input.rhythm.length === 0
      ? []
      : rhythmLines(input.rhythm)),
    ...(rejected.length === 0 ? [] : [`今天被换掉或放回库里的：${rejected.join('、')}——别再推荐这些。`]),
    `请从下面候选里挑出最适合今天的 ${input.count} 条，兼顾轻重与标签多样性，` +
      '碎片时间优先轻量任务，需要专注的任务放在较长的空闲段。',
    '只能推荐下面列出的 id，不要发明任务。每条给一句简短中文理由；' +
      (windows === null
        ? '能为某条安排时段时给 slot（HH:mm，必须落在空闲段内），否则 slot 置 null。'
        : 'slot 必须完整落在上面某一条空档内，不能早于现在；放不下或会跨午休就把 slot 置 null。'),
    '候选：',
    ...lines,
  ].join('\n');
}
export interface RawIntent {
  action?: string;
  taskId?: string | null;
  title?: string | null;
  requiresConfirmation?: boolean;
  kind?: string | null;
  weight?: string | null;
  tags?: unknown;
  cycle?: string | null;
  cycleWeekday?: number | null;
  estimatedMinutes?: number | null;
}

const ACTIONS = ['create', 'update', 'delete'] as const;
const KINDS = ['flexible', 'routine'] as const;
const WEIGHTS = ['light', 'medium', 'heavy'] as const;
const CYCLES = ['daily', 'weekday', 'weekend', 'weekly'] as const;
const MAX_TITLE = 200;

function pickAttributes(item: RawIntent): Partial<TaskIntent> {
  const attributes: Partial<TaskIntent> = {};
  if (typeof item.kind === 'string' && (KINDS as readonly string[]).includes(item.kind)) {
    attributes.kind = item.kind as TaskKind;
  }
  if (typeof item.weight === 'string' && (WEIGHTS as readonly string[]).includes(item.weight)) {
    attributes.weight = item.weight as TaskWeight;
  }
  if (typeof item.cycle === 'string' && (CYCLES as readonly string[]).includes(item.cycle)) {
    attributes.cycle = item.cycle as Cycle;
  }
  if (
    attributes.cycle === 'weekly' &&
    typeof item.cycleWeekday === 'number' &&
    Number.isInteger(item.cycleWeekday) &&
    item.cycleWeekday >= 0 &&
    item.cycleWeekday <= 6
  ) {
    attributes.cycleWeekday = item.cycleWeekday;
  }
  if (
    Array.isArray(item.tags) &&
    item.tags.every((tag) => typeof tag === 'string' && tag.length > 0)
  ) {
    attributes.tags = item.tags as string[];
  }
  if (
    typeof item.estimatedMinutes === 'number' &&
    Number.isInteger(item.estimatedMinutes) &&
    item.estimatedMinutes > 0
  ) {
    attributes.estimatedMinutes = item.estimatedMinutes;
  }
  return attributes;
}

/**
 * FR-75：模型输出先过校验——库里没有的 taskId 丢掉、缺标题或缺 taskId 的丢掉、
 * 删除一律要求确认、枚举外的属性归一为缺省。
 */
export function toTaskIntents(raw: readonly RawIntent[], taskIds: readonly string[]): TaskIntent[] {
  const allowed = new Set(taskIds);
  const intents: TaskIntent[] = [];

  for (const item of raw) {
    const action = (ACTIONS as readonly string[]).includes(item.action ?? '') ? (item.action as TaskIntent['action']) : null;
    if (action === null) {
      continue;
    }
    const title = typeof item.title === 'string' ? item.title.slice(0, MAX_TITLE) : null;
    const taskId = typeof item.taskId === 'string' && allowed.has(item.taskId) ? item.taskId : null;

    if (action === 'create') {
      if (title === null || title === '') {
        continue;
      }
      intents.push({ action, taskId: null, title, requiresConfirmation: false, ...pickAttributes(item) });
      continue;
    }
    if (taskId === null) {
      continue;
    }
    if (action === 'delete') {
      intents.push({ action, taskId, title, requiresConfirmation: true });
      continue;
    }
    intents.push({ action, taskId, title, requiresConfirmation: false, ...pickAttributes(item) });
  }

  return intents;
}

/** FR-75：把一句话与库里任务交给模型，只允许输出库里已有的 taskId。 */
export function buildParsePrompt(input: { text: string; tasks: readonly TaskRef[] }): string {
  const lines = input.tasks.map(
    (task) => `- id=${task.id} 「${task.title}」 类型=${task.kind} 状态=${task.status}`,
  );
  return [
    '你是弹性任务清单的指令解析助手。把用户的一句话拆成任务意图，只输出 JSON。',
    `用户指令：${input.text}`,
    '每条意图的字段：',
    '- action：create（新增）/ update（修改）/ delete（删除）',
    '- taskId：修改与删除必须填下面列表里的 id；新增填 null',
    '- title：新增必填；修改时填新标题；删除可填原标题',
    '- requiresConfirmation：删除必须为 true',
    '- kind：flexible（弹性任务）或 routine（每日固定项），不确定就省略',
    '- cycle：daily / weekday / weekend / weekly；weekly 必须同时给 cycleWeekday（0 = 周日，6 = 周六），「每周三」写成 cycle: weekly + cycleWeekday: 3',
    '- weight：light / medium / heavy；estimatedMinutes：正整数',
    '- tags：自由标签数组（常用 work / personal）；用户话里出现「标签」「分类」或 #xxx 时，必须按原话填进 tags，不要漏、不要改写成别的词；用户没提标签就不填（update 时尤其不要擅自清空）',
    '不要发明列表之外的 id，也不要输出多余说明。',
    '库里任务：',
    ...lines,
  ].join('\n');
}
