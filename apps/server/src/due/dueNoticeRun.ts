import type { BarkSender } from '../reminders/bark.js';

export interface DueNoticeDeps {
  tasks: { listPool(): Promise<Array<{ id: string; title: string; dueDate?: string | null; dueTime?: string | null }>> };
  db: { prepare(sql: string): { run(...args: unknown[]): unknown; get(...args: unknown[]): unknown } };
  sender: BarkSender;
  clock: { now(): Date };
  leadDays?: number;
  logger?: (message: string) => void;
}

export interface DueNoticeResult {
  date: string;
  target: string;
  sent: number;
}

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 约期前 N 天推一次：同一个 (today, task) 只推一次，DB 主键兜底。 */
export async function dueNoticeRun(deps: DueNoticeDeps, today: string): Promise<DueNoticeResult> {
  const lead = deps.leadDays ?? 2;
  const target = shift(today, lead);
  const tasks = await deps.tasks.listPool();
  const due = tasks.filter((task) => task.dueDate === target);
  let sent = 0;
  for (const task of due) {
    const existing = deps.db.prepare('SELECT 1 FROM due_notices WHERE date = ? AND task_id = ?').get(today, task.id);
    if (existing !== undefined) {
      continue;
    }
    const time = task.dueTime ? ` ${task.dueTime}` : '';
    const ok = await deps.sender.send({
      title: `${lead} 天后到期：${task.title}`,
      body: `${target}${time} 到期，记得提前排时间`,
      node: null,
    });
    if (!ok) {
      (deps.logger ?? console.warn)(`约期提醒推送失败：${task.title}`);
      continue;
    }
    deps.db.prepare('INSERT OR IGNORE INTO due_notices (date, task_id, sent_at) VALUES (?, ?, ?)').run(
      today,
      task.id,
      deps.clock.now().toISOString(),
    );
    sent += 1;
  }
  return { date: today, target, sent };
}
