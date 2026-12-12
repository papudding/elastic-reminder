import type { DatabaseSync } from 'node:sqlite';

export type AckStatus = 'pending' | 'confirmed' | 'abandoned';

export interface AckRecord {
  entryId: string;
  date: string;
  taskId: string;
  attempts: number;
  lastSentAt: string | null;
  status: AckStatus;
  confirmedAt: string | null;
  abandonedAt: string | null;
}

interface AckRow {
  entry_id: string;
  date: string;
  task_id: string;
  attempts: number;
  last_sent_at: string | null;
  status: AckStatus;
  confirmed_at: string | null;
  abandoned_at: string | null;
}

function toRecord(row: AckRow): AckRecord {
  return {
    entryId: row.entry_id,
    date: row.date,
    taskId: row.task_id,
    attempts: row.attempts,
    lastSentAt: row.last_sent_at,
    status: row.status,
    confirmedAt: row.confirmed_at,
    abandonedAt: row.abandoned_at,
  };
}

export interface AckStore {
  get(entryId: string): AckRecord | null;
  listByDate(date: string): AckRecord[];
  create(input: { entryId: string; date: string; taskId: string }): AckRecord;
  markSent(entryId: string, at: string): void;
  confirm(entryId: string, at: string): AckRecord | null;
  abandon(entryId: string, at: string): AckRecord | null;
}

/** 确认状态单独一张表：不混进今日条目的状态机，清计划也不影响提醒账本。 */
export function createSqliteAckStore(db: DatabaseSync): AckStore {
  return {
    get(entryId) {
      const row = db
        .prepare('SELECT * FROM routine_acks WHERE entry_id = ?')
        .get(entryId) as unknown as AckRow | undefined;
      return row === undefined ? null : toRecord(row);
    },
    listByDate(date) {
      const rows = db
        .prepare('SELECT * FROM routine_acks WHERE date = ? ORDER BY entry_id')
        .all(date) as unknown as AckRow[];
      return rows.map(toRecord);
    },
    create(input) {
      db.prepare(
        `INSERT OR IGNORE INTO routine_acks (entry_id, date, task_id, attempts, status)
         VALUES (?, ?, ?, 0, 'pending')`,
      ).run(input.entryId, input.date, input.taskId);
      const row = db
        .prepare('SELECT * FROM routine_acks WHERE entry_id = ?')
        .get(input.entryId) as unknown as AckRow;
      return toRecord(row);
    },
    markSent(entryId, at) {
      db.prepare(
        `UPDATE routine_acks SET attempts = attempts + 1, last_sent_at = ?
         WHERE entry_id = ? AND status = 'pending'`,
      ).run(at, entryId);
    },
    confirm(entryId, at) {
      db.prepare(
        `UPDATE routine_acks SET status = 'confirmed', confirmed_at = ?
         WHERE entry_id = ? AND status = 'pending'`,
      ).run(at, entryId);
      return this.get(entryId);
    },
    abandon(entryId, at) {
      db.prepare(
        `UPDATE routine_acks SET status = 'abandoned', abandoned_at = ?
         WHERE entry_id = ? AND status = 'pending'`,
      ).run(at, entryId);
      return this.get(entryId);
    },
  };
}
