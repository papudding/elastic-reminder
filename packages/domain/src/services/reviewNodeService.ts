import type { Task, TodayEntry } from '../model/index.js';
import type { Notifier, SettingsRepository } from '../ports/index.js';
import type { DailyFlowService } from './dailyFlowService.js';
import type { DrawService } from './drawService.js';
import type { RoutineService } from './routineService.js';
import type { TodayService } from './todayService.js';

/** 节点时间，HH:mm；收官时间也走同一条触发路径。 */
export type ReviewNode = string;

export interface ReviewNodeResult {
  ran: boolean;
  recycled: Task[];
  drawn: TodayEntry[];
  notified: boolean;
}

export interface ReviewNodeServiceDeps {
  dailyFlow: DailyFlowService;
  today: TodayService;
  draw: DrawService;
  routines: RoutineService;
  settings: SettingsRepository;
  notifier: Notifier;
}

/** FR-50～FR-53：四个回顾节点，只做轻量检查与轻通知。 */
export class ReviewNodeService {
  private readonly deps: ReviewNodeServiceDeps;

  constructor(deps: ReviewNodeServiceDeps) {
    this.deps = deps;
  }

  async runNode(node: ReviewNode, date: string): Promise<ReviewNodeResult> {
    const settings = await this.deps.settings.get();
    if (!settings.reviewNodes.includes(node) && node !== settings.closingTime) {
      return { ran: false, recycled: [], drawn: [], notified: false };
    }

    let recycled: Task[] = [];
    let drawn: TodayEntry[] = [];
    let body: string;
    if (node === settings.closingTime) {
      recycled = await this.deps.today.recycleUnfinished(date);
      body = recycled.length === 0 ? '今日收官，没有剩余任务' : `今日收官：${recycled.length} 条已留库，明天再抽`;
    } else if (node === '09:00') {
      const items = await this.deps.dailyFlow.openDay(date);
      const flexible = items.filter((item) => item.entry.source !== 'routine').length;
      body = `今日任务已就绪：${flexible} 条弹性任务`;
    } else {
      // 日间回顾自己负责投放固定项：当天没开过应用、直接跑下午节点时也不能漏。
      await this.deps.routines.materializeForDate(date);
      recycled = await this.deps.today.recycleUnfinished(date, {
        keepRoutineEntries: true,
        slotCutoff: node,
      });
      // 补抽只补回收掉的条数；一条没回收就不往清单里加新任务。
      drawn =
        recycled.length === 0
          ? []
          : (await this.deps.draw.draw(date, { count: recycled.length })).entries;
      body = `回收 ${recycled.length} 条，补抽 ${drawn.length} 条`;
    }

    let notified = false;
    if (settings.notificationsEnabled) {
      await this.deps.notifier.notify({ title: '弹性任务清单', body, node });
      notified = true;
    }
    return { ran: true, recycled, drawn, notified };
  }
}
