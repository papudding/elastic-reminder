export const DEFAULT_TAGS = ['work', 'personal'] as const;

export const DRAW_COUNT_MIN = 2;
export const DRAW_COUNT_MAX = 3;

export const REVIEW_NODES = ['09:00', '14:00', '17:00', '22:00'] as const;

/** 收官节点：把未完成的全部留库，不补抽。 */
export const CLOSING_NODE = '22:00';

/** 可安排任务的一天窗口，与首尾回顾节点对齐。 */
export const DAY_WINDOW_START = '09:00';
export const DAY_WINDOW_START_WORKDAY = '09:00';
/** 周末起得晚：不安排 10:00 之前的事。 */
export const DAY_WINDOW_START_WEEKEND = '10:00';
export const DAY_WINDOW_END = '22:00';

/** 午休：每天 12:00–14:00 不排任务。 */
export const LUNCH_START = '12:00';
export const LUNCH_END = '14:00';

/** FR-42：最长空闲缝隙不足该分钟数时视为碎片日，抽取优先轻量任务。 */
export const FRAGMENT_WINDOW_MINUTES = 60;

/** FR-34：近 30 天隐藏次数达到该值时提示降级进弹性库。 */
export const SKIP_SUGGEST_THRESHOLD = 4;

export const STALE_REMIND_DAYS = 365;
export const STALE_FREEZE_DAYS = 180;
