import type { BarkSender } from '../reminders/bark.js';

export interface DueDigestDeps {
  tasks: {
    listPool(): Promise<
      Array<{ id: string; title: string; dueDate?: string | null; status: string; progress: number }>
    >;
  };
  db: { prepare(sql: string): { run(...args: unknown[]): unknown; get(...args: unknown[]): unknown } };
  sender: BarkSender;
  clock: { now(): Date };
  logger?: (message: string) => void;
}

export interface DueDigestResult {
  yesterday: string;
  unfinished: number;
  sent: number;
}

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 截止日次日的晨报：昨天到截止日还没做完的有几条，早上 08:00 推一条。
 * 同一天只推一次（due_digests 主键兜底），重启也不会重复。
 */
export async function dueDigestRun(deps: DueDigestDeps, today: string): Promise<DueDigestResult> {
  const yesterday = shift(today, -1);
  const existing = deps.db.prepare('SELECT 1 FROM due_digests WHERE date = ?').get(yesterday);
  if (existing !== undefined) {
    return { yesterday, unfinished: 0, sent: 0 };
  }
  const tasks = await deps.tasks.listPool();
  const unfinished = tasks.filter(
    (task) => task.dueDate === yesterday && task.status !== 'archived' && task.progress < 100,
  );
  if (unfinished.length === 0) {
    return { yesterday, unfinished: 0, sent: 0 };
  }
  const names = unfinished.slice(0, 3).map((task) => task.title);
  const more = unfinished.length > names.length ? ` 等 ${unfinished.length} 条` : '';
  const ok = await deps.sender.send({
    title: `昨天有 ${unfinished.length} 条到截止日没做完`,
    body: `${names.join('、')}${more}，今天补上还是改期？`,
    node: null,
  });
  if (!ok) {
    (deps.logger ?? console.warn)('截止晨报推送失败');
    return { yesterday, unfinished: unfinished.length, sent: 0 };
  }
  deps.db
    .prepare('INSERT OR IGNORE INTO due_digests (date, count, sent_at) VALUES (?, ?, ?)')
    .run(yesterday, unfinished.length, deps.clock.now().toISOString());
  return { yesterday, unfinished: unfinished.length, sent: 1 };
}
