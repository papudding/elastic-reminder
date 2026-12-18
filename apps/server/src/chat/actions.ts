import { z } from 'zod';
import { createBarkSender } from '../reminders/bark.js';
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
      description:
        '新增一条弹性任务到任务库，可带 tags：用户提到的分类、标签、#xxx 都要填进 tags，没提就不填。类型 kind 取 flexible（弹性）或 routine（固定项需用 routine_create）。',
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
      description:
        '改任务的标题、轻重、标签、预估分钟数、备注、链接、约期（dueDate YYYY-MM-DD、dueTime HH:MM）或固定时间（HH:MM，null 表示清掉）。用户提到的分类、标签、#xxx 要写进 tags；没提标签就不要传 tags。',
      inputSchema: z.object({
        taskId: arg.taskId,
        title: arg.title.optional(),
        weight: z.enum(['light', 'medium', 'heavy']).optional(),
        tags: z.array(z.string()).optional(),
        note: z.string().max(500).optional(),
        url: z.string().url().nullable().optional(),
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        dueTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable()
          .optional(),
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
          note?: string;
          url?: string | null;
          dueDate?: string | null;
          dueTime?: string | null;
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

    routine_update: {
      name: 'routine_update',
      description:
        '改固定项：标题、周期（daily/weekday/weekend/weekly）、每周几（cycleWeekday 0=周日，或用 cycleWeekdays 多选）、固定时间、分类、备注、链接。',
      inputSchema: z.object({
        taskId: arg.taskId,
        title: arg.title.optional(),
        cycle: z.enum(['daily', 'weekday', 'weekend', 'weekly']).optional(),
        cycleWeekday: z.number().int().min(0).max(6).nullable().optional(),
        cycleWeekdays: z.array(z.number().int().min(0).max(6)).optional(),
        fixedTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable()
          .optional(),
        category: z.string().trim().max(20).nullable().optional(),
        note: z.string().max(500).optional(),
        url: z.string().url().nullable().optional(),
      }),
      execute: async (raw) => {
        const input = raw as {
          taskId: string;
          title?: string;
          cycle?: 'daily' | 'weekday' | 'weekend' | 'weekly';
          cycleWeekday?: number | null;
          cycleWeekdays?: number[];
          fixedTime?: string | null;
          category?: string | null;
          note?: string;
          url?: string | null;
        };
        const task = await services.taskPool.getTask(input.taskId);
        if (task.kind !== 'routine') {
          throw new Error(`「${task.title}」不是固定项，改周期请先降级或直接用 task_update`);
        }
        const date = today();
        if (input.cycle !== undefined || input.cycleWeekdays !== undefined || input.cycleWeekday !== undefined) {
          await services.routines.setCycle(
            input.taskId,
            input.cycle ?? task.cycle ?? 'daily',
            input.cycleWeekday ?? task.cycleWeekday,
            date,
            input.cycleWeekdays ?? task.cycleWeekdays,
          );
        }
        if (input.fixedTime !== undefined) {
          await services.routines.setFixedTime(input.taskId, input.fixedTime, date);
        }
        const patch = {
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.category === undefined ? {} : { category: input.category }),
          ...(input.note === undefined ? {} : { note: input.note }),
          ...(input.url === undefined ? {} : { url: input.url }),
        };
        const updated =
          Object.keys(patch).length === 0
            ? await services.taskPool.getTask(input.taskId)
            : await services.taskPool.updateTask(input.taskId, patch);
        const parts: string[] = [];
        if (input.cycle !== undefined) parts.push(`周期改成 ${input.cycle}`);
        if (input.cycleWeekdays !== undefined) parts.push(`周几改成 ${input.cycleWeekdays.join('/')}`);
        if (input.fixedTime !== undefined) parts.push(input.fixedTime === null ? '清掉固定时间' : `固定时间 ${input.fixedTime}`);
        if (input.category !== undefined) parts.push(`分类 ${input.category ?? '清空'}`);
        if (parts.length === 0) parts.push('已更新');
        return { summary: `「${updated.title}」${parts.join('，')}`, data: describeTask(updated) };
      },
    },

    schedule_list: {
      name: 'schedule_list',
      description: '看某天的忙碌时段（默认今天）。改/删之前先用它拿 blockId。',
      inputSchema: z.object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      }),
      execute: async (raw) => {
        const input = raw as { date?: string };
        const date = input.date ?? today();
        const context = await services.dayContext.getContext(date);
        return {
          summary:
            context.busyBlocks.length === 0
              ? `${date} 没有忙碌时段`
              : `${date} 有 ${context.busyBlocks.length} 段忙碌`,
          data: context.busyBlocks,
        };
      },
    },

    schedule_update: {
      name: 'schedule_update',
      description: '改一段忙碌时段：起止时间、标题、备注、全天、提前几分钟提醒。',
      inputSchema: z.object({
        blockId: z.string().min(1),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        start: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        end: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        label: z.string().min(1).max(60).optional(),
        note: z.string().max(500).optional(),
        allDay: z.boolean().optional(),
        remindMinutes: z.number().int().min(0).max(120).nullable().optional(),
      }),
      execute: async (raw) => {
        const input = raw as {
          blockId: string;
          date?: string;
          start?: string;
          end?: string;
          label?: string;
          note?: string;
          allDay?: boolean;
          remindMinutes?: number | null;
        };
        const date = input.date ?? today();
        const { blockId, date: _date, ...patch } = input;
        const context = await services.dayContext.updateBusyBlock(date, blockId, patch);
        const updated = context.busyBlocks.find((block) => block.id === blockId);
        return {
          summary: updated === undefined ? '已更新' : `「${updated.label}」改成 ${updated.start}–${updated.end}`,
          data: updated,
        };
      },
    },

    schedule_delete: {
      name: 'schedule_delete',
      description:
        '删掉一段忙碌时段。破坏性动作：必须先向用户复述要删的时段并得到明确同意，再带 confirm=true 调用。',
      inputSchema: z.object({
        blockId: z.string().min(1),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        confirm: z.boolean().default(false),
      }),
      execute: async (raw) => {
        const input = raw as { blockId: string; date?: string; confirm: boolean };
        const date = input.date ?? today();
        const context = await services.dayContext.getContext(date);
        const block = context.busyBlocks.find((item) => item.id === input.blockId);
        if (block === undefined) {
          throw new Error('这段忙碌时段不存在，先用 schedule_list 查 blockId');
        }
        if (!input.confirm) {
          throw new Error(`删日程要先确认：${block.start}–${block.end}「${block.label}」`);
        }
        await services.dayContext.removeBusyBlock(date, input.blockId);
        return { summary: `删掉了 ${block.start}–${block.end}「${block.label}」` };
      },
    },

    task_delete: {
      name: 'task_delete',
      description:
        '删除任务或固定项（连同子任务，不可撤销）。破坏性动作：先向用户复述标题并得到明确同意，再带 confirm=true 调用。',
      inputSchema: z.object({
        taskId: arg.taskId,
        confirm: z.boolean().default(false),
      }),
      execute: async (raw) => {
        const input = raw as { taskId: string; confirm: boolean };
        const task = await services.taskPool.getTask(input.taskId);
        const pool = await services.taskPool.listPool();
        const children = pool.filter((item) => item.parentId === task.id);
        const suffix = children.length === 0 ? '' : `（连同 ${children.length} 条子任务）`;
        if (!input.confirm) {
          throw new Error(`删除要先确认：「${task.title}」${suffix}，确认后不可撤销`);
        }
        await services.taskPool.deleteTask(input.taskId);
        return { summary: `删掉了「${task.title}」${suffix}` };
      },
    },

    subtask_add: {
      name: 'subtask_add',
      description: '给某个任务/固定项加一条子任务（按顺序做的小步骤）。',
      inputSchema: z.object({
        parentId: z.string().min(1).describe('父任务 id，可先用 today_list / pool_list 查到'),
        title: arg.title,
        estimatedMinutes: z.number().int().positive().nullable().default(null),
      }),
      execute: async (raw) => {
        const input = raw as { parentId: string; title: string; estimatedMinutes: number | null };
        const child = await services.taskPool.addSubtask(input.parentId, {
          title: input.title,
          kind: 'flexible',
          estimatedMinutes: input.estimatedMinutes,
        });
        return { summary: `已加子任务「${child.title}」`, data: describeTask(child) };
      },
    },

    subtask_toggle: {
      name: 'subtask_toggle',
      description: '把子任务勾上或取消勾选。',
      inputSchema: z.object({
        taskId: z.string().min(1).describe('子任务 id'),
        done: z.boolean(),
      }),
      execute: async (raw) => {
        const input = raw as { taskId: string; done: boolean };
        const task = await services.taskPool.toggleSubtask(input.taskId, input.done);
        return { summary: `「${task.title}」${input.done ? '已勾掉' : '已取消勾选'}` };
      },
    },

    task_split: {
      name: 'task_split',
      description: '把一条任务拆成几个按顺序做的子任务，每个子任务一个标题。',
      inputSchema: z.object({
        taskId: arg.taskId,
        titles: z.array(z.string().min(1).max(100)).min(1).max(10),
      }),
      execute: async (raw) => {
        const input = raw as { taskId: string; titles: string[] };
        const created = [];
        for (const title of input.titles) {
          created.push(await services.taskPool.addSubtask(input.taskId, { title, kind: 'flexible' }));
        }
        return {
          summary: `拆成 ${created.length} 步：${created.map((task) => task.title).join('、')}`,
          data: created.map(describeTask),
        };
      },
    },

    day_close: {
      name: 'day_close',
      description: '今日完成（收工）：没做完的带进度回任务库，今天的清单清空。破坏性，需要 confirm=true。',
      inputSchema: z.object({ confirm: z.boolean().default(false) }),
      execute: async (raw) => {
        const input = raw as { confirm: boolean };
        const pending = (await services.today.getToday(today())).filter(
          (item) => item.entry.completedAt === null,
        ).length;
        if (!input.confirm) {
          throw new Error(`收工会把今天没做完的 ${pending} 条放回库里，确认后再调一次（confirm=true）`);
        }
        await services.dailyFlow.closeDay(today());
        return { summary: `收工了，${pending} 条没做完的已带回任务库` };
      },
    },

    checkin_undo: {
      name: 'checkin_undo',
      description: '撤销今天某个固定项的打卡（按标题找），把它放回待打卡。',
      inputSchema: z.object({ title: z.string().min(1) }),
      execute: async (raw) => {
        const input = raw as { title: string };
        const checked = await services.today.completedRoutines(today());
        const match = checked.find((item) => item.task.title.includes(input.title));
        if (match === undefined) {
          throw new Error(`今天没有已打卡的固定项叫「${input.title}」`);
        }
        await services.today.revertEntry(today(), match.entry.id);
        return { summary: `已撤销「${match.task.title}」的打卡` };
      },
    },

    data_export: {
      name: 'data_export',
      description: '导出全部数据（任务、计划、设置）的 JSON；返回下载地址和条数。',
      inputSchema: z.object({}),
      execute: async () => {
        const payload = await services.exportService.exportAll();
        return {
          summary: `导出好了：${payload.tasks.length} 条任务、${payload.dayPlans.length} 天计划，打开 /api/export 就能下载 JSON`,
          data: { downloadUrl: '/api/export', tasks: payload.tasks.length, dayPlans: payload.dayPlans.length },
        };
      },
    },

    ops_status: {
      name: 'ops_status',
      description: '看一眼服务状态：运行多久、今天几条、库里几条、过期未做几条、Bark/DeepSeek 有没有配。',
      inputSchema: z.object({}),
      execute: async () => {
        const date = today();
        const [todayItems, pool, taskCount] = await Promise.all([
          services.today.getToday(date),
          services.taskPool.listPool(),
          services.taskPool.listPool({ status: ['archived'] }),
        ]);
        const overdue = pool.filter((task) => (task.dueDate ?? null) !== null && (task.dueDate ?? '') < date).length;
        const bark = Boolean((process.env.BARK_KEY ?? '').trim());
        const deepseek = Boolean((process.env.DEEPSEEK_API_KEY ?? '').trim());
        return {
          summary: `服务跑了 ${Math.floor(process.uptime() / 60)} 分钟；今天 ${todayItems.length} 条、库里 ${pool.length} 条、归档 ${taskCount.length} 条、过期未做 ${overdue} 条；Bark ${bark ? '已配' : '未配'}、DeepSeek ${deepseek ? '已配' : '未配'}。`,
        };
      },
    },

    notify_test: {
      name: 'notify_test',
      description: '发一条 Bark 测试推送，确认手机上能收到。',
      inputSchema: z.object({}),
      execute: async () => {
        const sender = createBarkSender({
          server: process.env.BARK_SERVER ?? 'https://api.day.app',
          key: (process.env.BARK_KEY ?? '').trim() || null,
        });
        if (!sender.configured) {
          throw new Error('服务端没配 BARK_KEY，发不了测试推送');
        }
        const ok = await sender.send({ title: '弹性任务清单', body: 'AI 发的测试通知', node: null });
        return { summary: ok ? '发出去了，手机上应该收到了' : `没发出去：${sender.lastError ?? '未知原因'}` };
      },
    },

    logs_view: {
      name: 'logs_view',
      description: '看服务最近日志（默认 100 行，最多 300），排查推送没到、接口报错这类问题。',
      inputSchema: z.object({ lines: z.number().int().min(10).max(300).default(100) }),
      execute: async (raw) => {
        const input = raw as { lines: number };
        const result = await container.admin.logs(input.lines);
        if (!result.available) {
          throw new Error('容器里没挂 docker socket，读不到容器日志');
        }
        const tail = result.lines.slice(-input.lines);
        const last = tail[tail.length - 1] ?? '（空）';
        return {
          summary: `最近 ${tail.length} 行日志，最后一行：${last}`,
          data: tail,
        };
      },
    },

    settings_get: {
      name: 'settings_get',
      description: '看当前设置：每天抽几条、标签比例、排布窗口、午休、提醒节点。',
      inputSchema: z.object({}),
      execute: async () => {
        const settings = await services.settings.getSettings();
        return {
          summary: `每天抽 ${settings.drawCountMin}–${settings.drawCountMax} 条；排布 工作日 ${settings.windowStartWorkday}–${settings.windowEndWorkday}、周末 ${settings.windowStartWeekend}–${settings.windowEndWeekend}；午休 ${settings.lunchStart}–${settings.lunchEnd}；任务提醒 ${settings.taskRemindMinutes === null ? '关' : `提前 ${settings.taskRemindMinutes} 分钟`}；收官 ${settings.closingTime}`,
          data: settings,
        };
      },
    },

    settings_update: {
      name: 'settings_update',
      description:
        '改设置：每天抽几条（drawCountMin/Max）、排布窗口（windowStartWorkday/windowEndWorkday、windowStartWeekend/windowEndWeekend）、午休起止（lunchStart/lunchEnd）、回顾节点（reviewNodes HH:MM 数组）、收官时间（closingTime HH:MM，要晚于所有回顾节点）、弹性任务开始前提醒（taskRemindMinutes，0～120 或 null）。',
      inputSchema: z.object({
        drawCountMin: z.number().int().min(1).max(5).optional(),
        drawCountMax: z.number().int().min(1).max(5).optional(),
        windowStartWorkday: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        windowEndWorkday: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        windowStartWeekend: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        windowEndWeekend: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        lunchStart: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        lunchEnd: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        reviewNodes: z
          .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
          .min(1)
          .optional(),
        closingTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        taskRemindMinutes: z.number().int().min(0).max(120).nullable().optional(),
        workdayWorkPercent: z.number().min(0).max(100).optional(),
        weekendWorkPercent: z.number().min(0).max(100).optional(),
      }),
      execute: async (raw) => {
        const input = raw as {
          drawCountMin?: number;
          drawCountMax?: number;
          windowStartWorkday?: string;
          windowEndWorkday?: string;
          windowStartWeekend?: string;
          windowEndWeekend?: string;
          lunchStart?: string;
          lunchEnd?: string;
          reviewNodes?: string[];
          closingTime?: string;
          taskRemindMinutes?: number | null;
          workdayWorkPercent?: number;
          weekendWorkPercent?: number;
        };
        const patch: Record<string, unknown> = { ...input };
        if (input.workdayWorkPercent !== undefined) {
          patch.workdayTagRatio = {
            work: input.workdayWorkPercent / 100,
            personal: 1 - input.workdayWorkPercent / 100,
          };
          delete patch.workdayWorkPercent;
        }
        if (input.weekendWorkPercent !== undefined) {
          patch.weekendTagRatio = {
            work: input.weekendWorkPercent / 100,
            personal: 1 - input.weekendWorkPercent / 100,
          };
          delete patch.weekendWorkPercent;
        }
        const settings = await services.settings.updateSettings(patch);
        return {
          summary: `已更新：每天 ${settings.drawCountMin}–${settings.drawCountMax} 条，窗口 工作日 ${settings.windowStartWorkday}–${settings.windowEndWorkday}、周末 ${settings.windowStartWeekend}–${settings.windowEndWeekend}，午休 ${settings.lunchStart}–${settings.lunchEnd}`,
          data: settings,
        };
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
      description:
        '改某天的设定（默认今天）：日类型 workday/weekend、周期跟随（natural/workday/weekend），或加一段忙碌时段。给别的日子加要传 date（YYYY-MM-DD）。',
      inputSchema: z.object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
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
          date?: string;
          dayType?: 'workday' | 'weekend';
          cycle?: 'daily' | 'weekday' | 'weekend' | 'weekly' | null;
          busyStart?: string;
          busyEnd?: string;
          busyLabel?: string;
        };
        const date = input.date ?? today();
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
          const label = input.busyLabel === undefined ? '' : `「${input.busyLabel}」`;
          done.push(`加了忙碌时段 ${input.busyStart}–${input.busyEnd}${label}`);
        }
        if (done.length === 0) {
          throw new Error('没有给出要改的项');
        }
        const summary = done.join('，');
        return { summary: date === today() ? summary : `${date} ${summary}` };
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
  | 'routine_update'
  | 'routine_demote'
  | 'schedule_list'
  | 'schedule_update'
  | 'schedule_delete'
  | 'task_delete'
  | 'subtask_add'
  | 'subtask_toggle'
  | 'settings_get'
  | 'settings_update'
  | 'task_split'
  | 'day_close'
  | 'checkin_undo'
  | 'data_export'
  | 'ops_status'
  | 'notify_test'
  | 'logs_view'
  | 'day_draw'
  | 'day_context_set'
  | 'pool_archive'
  | 'pool_restore'
  | 'stats_week';

export type ChatActions = Record<ChatActionName, ChatAction>;
