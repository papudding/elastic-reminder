import type { DatabaseSync } from 'node:sqlite';
import {
  todayEntrySchema,
  type DayPlan,
  type DayPlanRepository,
  type TodayEntry,
} from '@elastic-reminder/domain';

const COLUMNS =
  'id, date, task_id, source, "order", slot_start, slot_end, suggested_start, suggested_end, completed_at, skipped_at, closed_at, slot_ignored, ai_reason, created_at';
const PLACEHOLDERS = Array.from({ length: 15 }, () => '?').join(', ');

interface EntryRow {
  id: string;
  date: string;
  task_id: string;
  source: string;
  order: number;
  slot_start: string | null;
  slot_end: string | null;
  suggested_start: string | null;
  suggested_end: string | null;
  completed_at: string | null;
  skipped_at: string | null;
  closed_at: string | null;
  slot_ignored: number;
  ai_reason: string;
  created_at: string;
}

function toEntry(row: EntryRow): TodayEntry {
  return todayEntrySchema.parse({
    id: row.id,
    date: row.date,
    taskId: row.task_id,
    source: row.source,
    order: row.order,
    recommendedSlot:
      row.slot_start !== null && row.slot_end !== null ? { start: row.slot_start, end: row.slot_end } : null,
    suggestedSlot:
      row.suggested_start !== null && row.suggested_end !== null
        ? { start: row.suggested_start, end: row.suggested_end }
        : null,
    completedAt: row.completed_at,
    skippedAt: row.skipped_at,
    closedAt: row.closed_at,
    slotIgnored: row.slot_ignored === 1,
    aiReason: row.ai_reason,
    createdAt: row.created_at,
  });
}

function toValues(entry: TodayEntry): (string | number | null)[] {
  return [
    entry.id,
    entry.date,
    entry.taskId,
    entry.source,
    entry.order,
    entry.recommendedSlot?.start ?? null,
    entry.recommendedSlot?.end ?? null,
    entry.suggestedSlot?.start ?? null,
    entry.suggestedSlot?.end ?? null,
    entry.completedAt,
    entry.skippedAt,
    entry.closedAt,
    entry.slotIgnored ? 1 : 0,
    entry.aiReason,
    entry.createdAt,
  ];
}

export class SqliteDayPlanRepository implements DayPlanRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  async get(date: string): Promise<DayPlan> {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM today_entries WHERE date = ? ORDER BY "order" ASC`)
      .all(date) as unknown as EntryRow[];
    return { date, entries: rows.map(toEntry) };
  }

  async save(plan: DayPlan): Promise<void> {
    const deleteByDate = this.db.prepare('DELETE FROM today_entries WHERE date = ?');
    const insert = this.db.prepare(`INSERT INTO today_entries (${COLUMNS}) VALUES (${PLACEHOLDERS})`);
    this.db.exec('BEGIN');
    try {
      deleteByDate.run(plan.date);
      for (const entry of plan.entries) {
        insert.run(...toValues(entry));
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  async listRange(from: string, to: string): Promise<DayPlan[]> {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM today_entries WHERE date BETWEEN ? AND ? ORDER BY date ASC, "order" ASC`,
      )
      .all(from, to) as unknown as EntryRow[];

    const plans = new Map<string, DayPlan>();
    for (const row of rows) {
      const plan = plans.get(row.date) ?? { date: row.date, entries: [] };
      plan.entries.push(toEntry(row));
      plans.set(row.date, plan);
    }
    return [...plans.values()];
  }
}
