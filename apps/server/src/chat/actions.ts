import { z } from 'zod';
import type { ServerContainer } from '../container.js';

/**
 * 聊天面板能做的事：只读写本机数据，参数从模型来、结果给人看。
 * 不暴露删除和「今日完成」这类不可撤销的动作——那些留在卡片上点。
 */
const arg = {
  taskId: z.string().min(1).describe('任务 id，可先用 today_list / pool_list 查到'),
  title: z.string().min(1).max(200),
};

export interface ActionResult {
  /** 给用户看的一句话。 */
  summary: string;
  /** 给模型看的结构化结果。 */
  data?: unknown;
}

export interface ChatAction {
  name: string;
  description: string;
  inputSchema: z.ZodTypeAny;
  execute: (input: unknown) => Promise<ActionResult>;
}

/** 和服务端其它路由一致：按本机时区取日期。 */
function localDate(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function today(): string {
  return localDate(new Date());
}

function describeTask(task: {
  id: string;
  title: string;
  status: string;
  progress: number;
  weight: string;
  tags: readonly string[];
  estimatedMinutes: number | null;
  cycle: string | null;
}): Record<string, unknown> {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    progress: task.progress,
    weight: task.weight,
    tags: task.tags,
    estimatedMinutes: task.estimatedMinutes,
    cycle: task.cycle,
  };
}

export function createChatActions(container: ServerContainer): ChatActions {
  const services = container.services;

  async function findEntry(taskId: string): Promise<{ entryId: string; title: string } | null> {
    const items = await services.today.getToday(today());
    const hit = items.find((item) => item.task.id === taskId);
    return hit === undefined ? null : { entryId: hit.entry.id, title: hit.task.title };
  }

  async function requireEntry(taskId: string): Promise<{ entryId: string; title: string }> {
    const entry = await findEntry(taskId);
    if (entry === null) {
      throw new Error('这条任务不在今天的清单里');
    }
    return entry;
  }

  const definitions: Record<string, Omit<ChatAction, 'execute'> & { execute: (input: unknown) => Promise<ActionResult> }> = {
    today_list: {
      name: 'today_list',
      description: '看今天的清单：每条任务的标题、时段、进度、状态和 id。',
      inputSchema: z.object({}),
      execute: async () => {
        const date = today();
        const items = await services.today.getToday(date);
        return {
          summary: `今天有 ${items.length} 条`,
          data: items.map((item) => ({
            ...describeTask(item.task),
            slot: item.entry.recommendedSlot,
            skipped: item.entry.skippedAt !== null,
            completed: item.entry.completedAt !== null,
          })),
        };
      },
    },

    pool_list: {
      name: 'pool_list',
      description: '看任务库里的任务（不含今日清单），可按标题关键词过滤。',
      inputSchema: z.object({ query: z.string().optional(), limit: z.number().int().min(1).max(50).default(20) }),
      execute: async (raw) => {
        const input = raw as { query?: string; limit: number };
        const tasks = await services.taskPool.listPool();
        const keyword = input.query?.trim().toLowerCase() ?? '';
        const matched = keyword === '' ? tasks : tasks.filter((task) => task.title.toLowerCase().includes(keyword));
        return {
          summary: `库里匹配 ${matched.length} 条`,
          data: matched.slice(0, input.limit).map(describeTask),
        };
      },
    },

    task_add: {
      name: 'task_add',
      description: '新增一条弹性任务到任务库。类型 kind 取 flexible（弹性）或 routine（固定项需用 routine_create）。',
      inputSchema: z.object({
        title: arg.title,
        weight: z.enum(['light', 'medium', 'heavy']).default('medium'),
        tags: z.array(z.string()).default([]),
        estimatedMinutes: z.number().int().positive().nullable().default(null),
        kind: z.enum(['flexible']).default('flexible'),
      }),
      execute: async (raw) => {
        const input = raw as {
          title: string;
          weight: 'light' | 'medium' | 'heavy';
          tags: string[];
          estimatedMinutes: number | null;
          kind: 'flexible';
        };
        const task = await services.taskPool.createTask({
          title: input.title,
          kind: input.kind,
          weight: input.weight,
          tags: input.tags,
          estimatedMinutes: input.estimatedMinutes,
        });
        return { summary: `已加入任务库「${task.title}」`, data: describeTask(task) };
      },
    },

    task_update: {
      name: 'task_update',
      description: '改任务的标题、轻重、标签、预估分钟数或固定时间（HH:MM，null 表示清掉）。',
      inputSchema: z.object({
        taskId: arg.taskId,
        title: arg.title.optional(),
        weight: z.enum(['light', 'medium', 'heavy']).optional(),
        tags: z.array(z.string()).optional(),
        estimatedMinutes: z.number().int().positive().nullable().optional(),
        fixedTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable()
          .optional(),
      }),
      execute: async (raw) => {
        const input = raw as {
          taskId: string;
          title?: string;
          weight?: 'light' | 'medium' | 'heavy';
          tags?: string[];
          estimatedMinutes?: number | null;
          fixedTime?: string | null;
        };
        const { taskId, ...patch } = input;
        const task = await services.taskPool.updateTask(taskId, patch);
        return { summary: `已更新「${task.title}」`, data: describeTask(task) };
      },
    },

    task_progress: {
      name: 'task_progress',
      description: '改任务进度：给 value（0-100 绝对值）或 delta（+10 / -10 这类增量），二选一。',
      inputSchema: z.object({
        taskId: arg.taskId,
        value: z.number().int().min(0).max(100).optional(),
        delta: z.number().int().optional(),
      }),
      execute: async (raw) => {
        const input = raw as { taskId: string; value?: number; delta?: number };
        if (input.value === undefined && input.delta === undefined) {
          throw new Error('value 和 delta 至少给一个');
        }
        const task = await services.taskPool.getTask(input.taskId);
        const next = Math.min(100, Math.max(0, input.value ?? task.progress + (input.delta ?? 0)));
        const updated = await services.taskPool.setProgress(input.taskId, next);
        return { summary: `「${updated.title}」进度到 ${updated.progress}%`, data: describeTask(updated) };
      },
    },

    task_complete: {
      name: 'task_complete',
      description: '把今日清单里的一条任务标记完成（弹性任务会按进度归档，固定项算打卡）。',
      inputSchema: z.object({ taskId: arg.taskId }),
      execute: async (raw) => {
        const input = raw as { taskId: string };
        const entry = await requireEntry(input.taskId);
        const task = await services.taskPool.getTask(input.taskId);
        if (task.progress < 100) {
          await services.taskPool.setProgress(input.taskId, 100);
        }
        await services.today.completeEntry(today(), entry.entryId);
        return { summary: `已完成「${entry.title}」` };
      },
    },

    task_return_to_pool: {
      name: 'task_return_to_pool',
      description: '把今日清单里的弹性任务放回任务库；固定项请用 routine_skip_today。',
      inputSchema: z.object({ taskId: arg.taskId }),
      execute: async (raw) => {
        const input = raw as { taskId: string };
        const entry = await requireEntry(input.taskId);
        const task = await services.today.returnToPool(today(), entry.entryId);
        return { summary: `「${task.title}」已放回库里` };
      },
    },

    task_swap: {
      name: 'task_swap',
      description: '把今日清单里的弹性任务换成库里另一条（自动挑第一条不在今天的）。',
      inputSchema: z.object({ taskId: arg.taskId }),
      execute: async (raw) => {
        const input = raw as { taskId: string };
        const entry = await requireEntry(input.taskId);
        const items = await services.today.getToday(today());
        const inToday = new Set(items.map((item) => item.task.id));
        const candidates = (await services.taskPool.listPool()).filter((task) => !inToday.has(task.id));
        const next = candidates[0];
        if (next === undefined) {
          throw new Error('库里没有可换的任务');
        }
        await services.today.replaceEntry(today(), entry.entryId, next.id);
        return { summary: `「${entry.title}」换成了「${next.title}」` };
      },
    },

    task_slot: {
      name: 'task_slot',
      description: '改今日任务的建议时段，start/end 用 HH:MM。',
      inputSchema: z.object({
        taskId: arg.taskId,
        start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      }),
      execute: async (raw) => {
        const input = raw as { taskId: string; start: string; end: string };
        const entry = await requireEntry(input.taskId);
        await services.today.setEntrySlot(today(), entry.entryId, { start: input.start, end: input.end });
        return { summary: `「${entry.title}」改到 ${input.start}–${input.end}` };
      },
    },

    routine_skip_today: {
      name: 'routine_skip_today',
      description: '今天不打卡某个固定项（只影响今天）。',
      inputSchema: z.object({ taskId: arg.taskId }),
      execute: async (raw) => {
        const input = raw as { taskId: string };
        const entry = await requireEntry(input.taskId);
        await services.today.skipEntry(today(), entry.entryId);
        return { summary: `今天先跳过「${entry.title}」` };
      },
    },

    routine_create: {
      name: 'routine_create',
      description: '新建固定项：每天或每周某天，可带固定时间 HH:MM。',
      inputSchema: z.object({
        title: arg.title,
        cycle: z.enum(['daily', 'weekly']).default('daily'),
        cycleWeekday: z.number().int().min(0).max(6).nullable().default(null),
        fixedTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable()
          .default(null),
      }),
      execute: async (raw) => {
        const input = raw as {
          title: string;
          cycle: 'daily' | 'weekly';
          cycleWeekday: number | null;
          fixedTime: string | null;
        };
        const task = await services.routines.createRoutine({
          title: input.title,
          kind: 'routine',
          cycle: input.cycle,
          cycleWeekday: input.cycleWeekday,
          fixedTime: input.fixedTime,
        });
        // 建完立刻排进今天，用户不用再手动刷新
        await services.routines.materializeForDate(today());
        if (input.fixedTime !== null) {
          await services.routines.setFixedTime(task.id, input.fixedTime, today());
        }
        return { summary: `已建固定项「${task.title}」`, data: describeTask(task) };
      },
    },

    routine_demote: {
      name: 'routine_demote',
      description: '把固定项降级成普通弹性任务。',
      inputSchema: z.object({ taskId: arg.taskId }),
      execute: async (raw) => {
        const input = raw as { taskId: string };
        const task = await services.routines.demoteToFlexible(input.taskId);
        return { summary: `「${task.title}」已降级成弹性任务` };
      },
    },

    day_draw: {
      name: 'day_draw',
      description: '现在就从库里抽一条补进今天的清单。',
      inputSchema: z.object({}),
      execute: async () => {
        const result = await services.draw.draw(today());
        const added = result.entries.map((entry) => entry.taskId).length;
        return { summary: added === 0 ? '库里没有可抽的任务' : `抽了 ${added} 条进今天` };
      },
    },

    day_context_set: {
      name: 'day_context_set',
      description: '改今天的设定：日类型 workday/weekend、周期跟随（natural/workday/weekend），或加一段忙碌时段。',
      inputSchema: z.object({
        dayType: z.enum(['workday', 'weekend']).optional(),
        cycle: z.enum(['daily', 'weekday', 'weekend', 'weekly']).nullable().optional(),
        busyStart: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        busyEnd: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        busyLabel: z.string().max(40).optional(),
      }),
      execute: async (raw) => {
        const input = raw as {
          dayType?: 'workday' | 'weekend';
          cycle?: 'daily' | 'weekday' | 'weekend' | 'weekly' | null;
          busyStart?: string;
          busyEnd?: string;
          busyLabel?: string;
        };
        const date = today();
        const done: string[] = [];
        if (input.dayType !== undefined) {
          await services.dayContext.setDayType(date, input.dayType);
          done.push(input.dayType === 'workday' ? '设成上班日' : '设成周末');
        }
        if (input.cycle !== undefined) {
          await services.dayContext.setCycleOverride(date, input.cycle);
          done.push(input.cycle === null ? '周期恢复跟随自然' : `周期改成 ${input.cycle}`);
        }
        if (input.busyStart !== undefined && input.busyEnd !== undefined) {
          await services.dayContext.addBusyBlock(date, {
            start: input.busyStart,
            end: input.busyEnd,
            label: input.busyLabel ?? '忙碌',
          });
          done.push(`加了忙碌时段 ${input.busyStart}–${input.busyEnd}`);
        }
        if (done.length === 0) {
          throw new Error('没有给出要改的项');
        }
        return { summary: done.join('，') };
      },
    },

    pool_archive: {
      name: 'pool_archive',
      description: '把任务归档（不再被抽到，可再放回库里）。',
      inputSchema: z.object({ taskId: arg.taskId }),
      execute: async (raw) => {
        const input = raw as { taskId: string };
        const task = await services.taskPool.archiveTask(input.taskId);
        return { summary: `「${task.title}」已归档` };
      },
    },

    pool_restore: {
      name: 'pool_restore',
      description: '把归档的任务放回库里。',
      inputSchema: z.object({ taskId: arg.taskId }),
      execute: async (raw) => {
        const input = raw as { taskId: string };
        const task = await services.taskPool.restoreTask(input.taskId);
        return { summary: `「${task.title}」已放回库里` };
      },
    },

    stats_week: {
      name: 'stats_week',
      description: '看最近几周每天抽了几条、完成几条。',
      inputSchema: z.object({ weeks: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1) }),
      execute: async (raw) => {
        const input = raw as { weeks: 1 | 2 | 3 };
        const end = today();
        const start = new Date(`${end}T00:00:00`);
        start.setDate(start.getDate() - input.weeks * 7 + 1);
        const from = localDate(start);
        const rows = await services.stats.weeklyCompletion(from, end);
        const total = rows.reduce(
          (acc, row) => ({
            drawn: acc.drawn + row.drawnCount,
            completed: acc.completed + row.completedCount,
          }),
          { drawn: 0, completed: 0 },
        );
        return {
          summary: `近 ${input.weeks} 周抽取 ${total.drawn} 条、完成 ${total.completed} 条`,
          data: rows,
        };
      },
    },
  };

  // 统一在入口解析参数：默认值、枚举、正则都在这里生效，直接调用 execute 也不会漏。
  const wrap = (action: (typeof definitions)[keyof typeof definitions]): ChatAction => ({
    name: action.name,
    description: action.description,
    inputSchema: action.inputSchema,
    execute: async (input: unknown) => action.execute(action.inputSchema.parse(input)),
  });

  return Object.fromEntries(
    Object.entries(definitions).map(([name, action]) => [name, wrap(action)]),
  ) as ChatActions;
}

export type ChatActionName =
  | 'today_list'
  | 'pool_list'
  | 'task_add'
  | 'task_update'
  | 'task_progress'
  | 'task_complete'
  | 'task_return_to_pool'
  | 'task_swap'
  | 'task_slot'
  | 'routine_skip_today'
  | 'routine_create'
  | 'routine_demote'
  | 'day_draw'
  | 'day_context_set'
  | 'pool_archive'
  | 'pool_restore'
  | 'stats_week';

export type ChatActions = Record<ChatActionName, ChatAction>;
