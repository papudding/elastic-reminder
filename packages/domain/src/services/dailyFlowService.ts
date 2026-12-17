import type { Task } from '../model/index.js';
import type { DrawService } from './drawService.js';
import type { RoutineService } from './routineService.js';
import type { TodayItem, TodayService } from './todayService.js';

export interface DailyFlowServiceDeps {
  today: TodayService;
  draw: DrawService;
  routines: RoutineService;
}

export interface OpenDayOptions {
  /** 页面读取场景：用户今天主动放回过任务且清单为空时，不自动补抽。 */
  respectManualReturn?: boolean;
}

/** PRD 5.1 每日主流程：投放固定项 → 抽取弹性任务 → 执行 → 回顾回收。 */
export class DailyFlowService {
  private readonly deps: DailyFlowServiceDeps;

  constructor(deps: DailyFlowServiceDeps) {
    this.deps = deps;
  }

  /** 打开当天：固定项按周期投放，今天还没有弹性任务时抽一次。 */
  async openDay(date: string, options: OpenDayOptions = {}): Promise<TodayItem[]> {
    // 先扫一遍以前几天没回收的条目，服务端漏跑收官节点也不会把任务卡住。
    await this.deps.today.recycleBefore(date);
    await this.deps.routines.materializeForDate(date);
    // 约期就在今天的任务先占位，再按剩余名额抽取。
    await this.deps.today.includeDueTasks(date);
    // 状态兜底：标记「今天」却不在清单里的放回库；清单里有条目却还在库的归位。
    await this.deps.today.syncTodayStatus(date);
    const items = await this.deps.today.getToday(date);
    const hasFlexible = items.some((item) => item.entry.source !== 'routine');
    const skipAutoDraw =
      options.respectManualReturn === true && (await this.deps.today.hasManualReturnOn(date));
    if (!hasFlexible && !skipAutoDraw) {
      await this.deps.draw.draw(date);
    }
    return this.deps.today.getToday(date);
  }

  /** 「今日完成」：未做完的带进度回库。 */
  async closeDay(date: string): Promise<Task[]> {
    return this.deps.today.recycleUnfinished(date);
  }
}
