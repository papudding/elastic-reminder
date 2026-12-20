export type TabKey = 'today' | 'pool' | 'schedule' | 'routines' | 'stats' | 'settings' | 'admin';
export type PrimaryTabKey = Exclude<TabKey, 'admin'>;

export const PRIMARY_TABS: { key: PrimaryTabKey; label: string }[] = [
  { key: 'today', label: '今日' },
  { key: 'pool', label: '任务库' },
  { key: 'schedule', label: '日程' },
  { key: 'routines', label: '固定项' },
  { key: 'stats', label: '统计' },
  { key: 'settings', label: '设置' },
];
