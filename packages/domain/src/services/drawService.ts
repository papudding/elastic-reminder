import { ConflictError, NotFoundError } from '../errors.js';
import { FRAGMENT_WINDOW_MINUTES } from '../constants.js';
import {
  taskSchema,
  todayEntrySchema,
  type DayContext,
  type DayPlan,
  type Settings,
  type Task,
  type TimeSlot,
  type TodayEntry,
} from '../model/index.js';
import type {
  AiAdvisor,
  Clock,
  DayContextRepository,
  DayPlanRepository,
  DrawSuggestion,
  IdGenerator,
  RandomSource,
  SettingsRepository,
  TaskRepository,
} from '../ports/index.js';
import {
  assertTransition,
  collectCandidates,
  defaultDayContext,
  freeSchedulingWindows,
  isDrawable,
  selectDraw,
  slotFitsWindows,
  toMinutes,
  type DrawCandidate,
} from '../rules/index.js';

export interface DrawOptions {
  /** 留空则按设置里的抽取下限（默认 2 条）。 */
  count?: number;
  /** 外部预先取好的 AI 建议；给了就不再调顾问（手机端用它把网络调用挪出串行队列）。 */
  suggestions?: readonly DrawSuggestion[];
}

/** FR-70：给顾问的输入，只读，不含任何写入。 */
export interface AiDrawInput {
  date: string;
  candidates: Task[];
  context: DayContext;
  settings: Settings;
}

interface ResolvedDraw {
  plan: DayPlan;
  context: DayContext;
  settings: Settings;
  fitting: DrawCandidate[];
  fragmented: boolean;
  /** 非 null 表示今天不抽任务。 */
  skipReason: string | null;
}

export interface DrawResult {
  entries: TodayEntry[];
  plan: DayPlan;
  /** 没抽到任务时说明原因，例如当天没有空闲缝隙。 */
  reasons: Record<string, string>;
}

export interface DrawServiceDeps {
  tasks: TaskRepository;
  dayPlans: DayPlanRepository;
  dayContexts: DayContextRepository;
  settings: SettingsRepository;
  clock: Clock;
  ids: IdGenerator;
  random: RandomSource;
  /** FR-17：仅当 settings.drawEngine = 'ai' 时使用；缺省即纯规则。 */
  advisor?: AiAdvisor;
  /** FR-73：抽完后把没时段或时段不合格的条目交给规则排布。 */
  schedule?: { recommendSlots(date: string): Promise<DayPlan> };
}

export class DrawService {
  private readonly deps: DrawServiceDeps;

  constructor(deps: DrawServiceDeps) {
    this.deps = deps;
  }

  /** FR-11 / FR-13：候选只来自在库弹性任务，抽取粒度取设置里的偏好（FR-15）。 */
  async listCandidates(): Promise<DrawCandidate[]> {
    const settings = await this.deps.settings.get();
    const tasks = await this.deps.tasks.list();
    return collectCandidates(tasks, settings.drawGranularity);
  }

  /** 只读：把候选、当天上下文与设置交给调用方，由它在写入队列之外问模型。 */
  async prepareAiInput(date: string): Promise<AiDrawInput> {
    const resolved = await this.resolve(date);
    return {
      date,
      candidates: resolved.fitting.map((candidate) => candidate.task),
      context: resolved.context,
      settings: resolved.settings,
    };
  }

  private async resolve(date: string): Promise<ResolvedDraw> {
    const plan = await this.deps.dayPlans.get(date);
    const context = (await this.deps.dayContexts.get(date)) ?? defaultDayContext(date);
    const settings = await this.deps.settings.get();

    // FR-41：忙碌时段把当天窗口全占满时没有可安排的空档，今天不抽任务。
    const windows = freeSchedulingWindows({
      date,
      dayType: context.dayType,
      busyBlocks: context.busyBlocks,
      settings,
      now: this.deps.clock.now(),
    });
    if (windows.length === 0) {
      return { plan, context, settings, fitting: [], fragmented: false, skipReason: '当天没有空闲时段，今天不抽任务' };
    }

    const alreadyToday = new Set(plan.entries.map((entry) => entry.taskId));
    const candidates = (await this.listCandidates()).filter(
      (candidate) =>
        !alreadyToday.has(candidate.task.id) &&
        // 约期在未来的任务不提前抽；到期当天由 includeDueTasks 直接放进清单。
        (candidate.task.dueDate === null ||
          candidate.task.dueDate === undefined ||
          candidate.task.dueDate <= date),
    );

    // FR-42：填了预估耗时的任务要能放进至少一条空闲缝隙；缝隙都很短时优先轻量。
    const windowMinutes = windows.map((window) => toMinutes(window.end) - toMinutes(window.start));
    const fitting = candidates.filter(
      (candidate) =>
        candidate.task.estimatedMinutes === null ||
        windowMinutes.some((minutes) => minutes >= (candidate.task.estimatedMinutes ?? 0)),
    );
    if (candidates.length > 0 && fitting.length === 0) {
      return { plan, context, settings, fitting: [], fragmented: false, skipReason: '空闲缝隙放不下现有任务的预估耗时' };
    }
    return {
      plan,
      context,
      settings,
      fitting,
      fragmented: Math.max(...windowMinutes) < FRAGMENT_WINDOW_MINUTES,
      skipReason: null,
    };
  }

  /** FR-10 / FR-12：抽 2～3 条，且至少含一条轻量任务。 */
  async draw(date: string, options?: DrawOptions): Promise<DrawResult> {
    const resolved = await this.resolve(date);
    const { plan, context, settings, fitting, fragmented } = resolved;
    if (resolved.skipReason !== null) {
      return { entries: [], plan, reasons: { [date]: resolved.skipReason } };
    }
    // 池里没有可抽任务时直接说明，不拿空候选去问模型，也不谎报「AI 不可用」。
    if (fitting.length === 0) {
      return { entries: [], plan, reasons: { [date]: '库里没有可抽取的任务' } };
    }

    // FR-16：标签比例按当天日类型取（手动切换日类型同样生效）。
    const tagRatio = context.dayType === 'workday' ? settings.workdayTagRatio : settings.weekendTagRatio;
    const count = options?.count ?? settings.drawCountMin;
    const reasons: Record<string, string> = {};
    const slots = new Map<string, TimeSlot>();
    const aiReasons = new Map<string, string>();
    let picked: DrawCandidate[];

    if (settings.drawEngine === 'ai' && options?.suggestions !== undefined) {
      // 建议已在队列外取好；落库前照样按候选校验。
      picked = this.applySuggestions(fitting, options.suggestions, count) ?? [];
      if (picked.length > 0) {
        for (const suggestion of options.suggestions) {
          if (suggestion.recommendedSlot !== null) {
            slots.set(suggestion.taskId, suggestion.recommendedSlot);
          }
          if (suggestion.reason !== '') {
            aiReasons.set(suggestion.taskId, suggestion.reason);
          }
        }
      }
      if (picked.length === 0) {
        picked = selectDraw(fitting, count, () => this.deps.random.next(), { tagRatio, fragmented });
        slots.clear();
        aiReasons.clear();
        reasons.fallback = 'AI 推荐不可用，已按基础规则抽取';
      }
    } else if (settings.drawEngine === 'ai' && this.deps.advisor === undefined) {
      picked = selectDraw(fitting, count, () => this.deps.random.next(), { tagRatio, fragmented });
      reasons.fallback = '未配置 AI 服务，已按基础规则抽取';
    } else if (settings.drawEngine === 'ai' && this.deps.advisor !== undefined) {
      // FR-70：AI 先看候选再推荐；每个节点最多一次调用。
      picked = [];
      try {
        const suggestions = await this.deps.advisor.recommendDraw({
          date,
          candidates: fitting.map((candidate) => candidate.task),
          context,
          settings,
        });
        picked = this.applySuggestions(fitting, suggestions, count) ?? [];
        if (picked.length > 0) {
          for (const suggestion of suggestions) {
            if (suggestion.recommendedSlot !== null) {
              slots.set(suggestion.taskId, suggestion.recommendedSlot);
            }
            if (suggestion.reason !== '') {
              aiReasons.set(suggestion.taskId, suggestion.reason);
            }
          }
        }
      } catch {
        picked = [];
      }
      if (picked.length === 0) {
        picked = selectDraw(fitting, count, () => this.deps.random.next(), { tagRatio, fragmented });
        slots.clear();
        aiReasons.clear();
        reasons.fallback = 'AI 推荐不可用，已按基础规则抽取';
      }
    } else {
      picked = selectDraw(fitting, count, () => this.deps.random.next(), { tagRatio, fragmented });
    }

    const nowDate = this.deps.clock.now();
    const now = nowDate.toISOString();
    // FR-73：AI 给的时段先按当天真实空档校验；午休、窗口外、忙碌时段或已占用时段一律作废。
    const allowedWindows = freeSchedulingWindows({
      date,
      dayType: context.dayType,
      busyBlocks: context.busyBlocks,
      occupied: plan.entries
        .map((entry) => entry.recommendedSlot)
        .filter((slot): slot is TimeSlot => slot !== null),
      settings,
      now: nowDate,
    });
    const acceptedSlots: TimeSlot[] = [];
    const checkedSlot = (slot: TimeSlot | null): TimeSlot | null => {
      if (slot === null || !slotFitsWindows(slot, allowedWindows)) {
        return null;
      }
      const start = toMinutes(slot.start);
      const end = toMinutes(slot.end);
      const collides = acceptedSlots.some(
        (other) => start < toMinutes(other.end) && toMinutes(other.start) < end,
      );
      if (collides) {
        return null;
      }
      acceptedSlots.push(slot);
      return slot;
    };
    const entries: TodayEntry[] = [];
    for (const [index, candidate] of picked.entries()) {
      assertTransition(candidate.task.status, 'today');
      await this.deps.tasks.update(
        taskSchema.parse({ ...candidate.task, status: 'today', lastTouchedAt: now, updatedAt: now }),
      );
      const slot = checkedSlot(slots.get(candidate.task.id) ?? null);
      entries.push(
        todayEntrySchema.parse({
          id: this.deps.ids.next(),
          date,
          taskId: candidate.task.id,
          source: 'draw',
          order: index,
          recommendedSlot: slot,
          // 跟规则排布一样记下「自动给的时段」；用户之后手动改，才分得清是不是改过。
          suggestedSlot: slot,
          aiReason: aiReasons.get(candidate.task.id) ?? '',
          completedAt: null,
          createdAt: now,
        }),
      );
    }

    let nextPlan: DayPlan = { date, entries: [...plan.entries, ...entries] };
    if (entries.length > 0) {
      await this.deps.dayPlans.save(nextPlan);
      if (this.deps.schedule !== undefined) {
        try {
          nextPlan = await this.deps.schedule.recommendSlots(date);
          const byId = new Map(nextPlan.entries.map((entry) => [entry.id, entry]));
          for (const [index, entry] of entries.entries()) {
            entries[index] = byId.get(entry.id) ?? entry;
          }
        } catch {
          // 排时段失败不影响已经抽中的条目，页面下次打开还会再排一次。
        }
      }
    }
    return { entries, plan: nextPlan, reasons };
  }

  /**
   * FR-72：AI 只给顺序，落库前仍然校验——非法或不在候选里的建议丢掉，
   * 名额不足用规则补齐；建议里没有轻量时强制换入一条，防止硬骨头沉底。
   * 返回 null 表示 AI 没有给出任何可用建议。
   */
  private applySuggestions(
    fitting: readonly DrawCandidate[],
    suggestions: readonly DrawSuggestion[],
    count: number,
  ): DrawCandidate[] | null {
    const byId = new Map(fitting.map((candidate) => [candidate.task.id, candidate]));
    const valid = suggestions.filter((suggestion) => byId.has(suggestion.taskId));
    if (valid.length === 0) {
      return null;
    }

    const chosen: DrawCandidate[] = [];
    for (const suggestion of valid) {
      const candidate = byId.get(suggestion.taskId) as DrawCandidate;
      if (!chosen.includes(candidate)) {
        chosen.push(candidate);
      }
      if (chosen.length >= count) {
        break;
      }
    }

    if (chosen.length > 0 && !chosen.some((candidate) => candidate.task.weight === 'light')) {
      const light = fitting.find((candidate) => candidate.task.weight === 'light');
      if (light !== undefined) {
        if (chosen.length < count) {
          chosen.push(light);
        } else {
          const lastIndex = chosen.findLastIndex((candidate) => candidate.task.weight !== 'light');
          if (lastIndex >= 0) {
            chosen[lastIndex] = light;
          }
        }
      }
    }

    if (chosen.length < count) {
      const rest = selectDraw(
        fitting.filter((candidate) => !chosen.includes(candidate)),
        count - chosen.length,
        () => this.deps.random.next(),
      );
      chosen.push(...rest);
    }
    return chosen;
  }

  /** FR-14 配套：手动把库里的一条任务放进今日列表。 */
  async drawSpecific(date: string, taskId: string): Promise<TodayEntry> {
    const task = await this.deps.tasks.get(taskId);
    if (task === null) {
      throw new NotFoundError(`任务 ${taskId}`);
    }
    if (!isDrawable(task)) {
      throw new ConflictError('只能从在库的弹性任务里挑');
    }

    const plan = await this.deps.dayPlans.get(date);
    if (plan.entries.some((entry) => entry.taskId === taskId)) {
      throw new ConflictError('这条任务已经在今日列表里');
    }

    const now = this.deps.clock.now().toISOString();
    assertTransition(task.status, 'today');
    await this.deps.tasks.update(
      taskSchema.parse({ ...task, status: 'today', lastTouchedAt: now, updatedAt: now }),
    );

    const entry = todayEntrySchema.parse({
      id: this.deps.ids.next(),
      date,
      taskId,
      source: 'manual',
      order: plan.entries.length,
      recommendedSlot: null,
      completedAt: null,
      createdAt: now,
    });
    await this.deps.dayPlans.save({ date, entries: [...plan.entries, entry] });
    return entry;
  }
}
