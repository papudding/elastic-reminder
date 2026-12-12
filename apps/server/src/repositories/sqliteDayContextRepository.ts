import type { DatabaseSync } from 'node:sqlite';
import {
  dayContextSchema,
  type BusyBlock,
  type DayContext,
  type DayContextRepository,
} from '@elastic-reminder/domain';

interface ContextRow {
  date: string;
  day_type: string;
  cycle_override: string | null;
}

interface BlockRow {
  id: string;
  start_time: string;
  end_time: string;
  label: string;
  note: string;
  remind_minutes: number | null;
  remind_paused: number;
  all_day: number;
  source: string;
}

export class SqliteDayContextRepository implements DayContextRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  async get(date: string): Promise<DayContext | null> {
    const row = this.db
      .prepare('SELECT date, day_type, cycle_override FROM day_contexts WHERE date = ?')
      .get(date) as unknown as ContextRow | undefined;
    if (row === undefined) {
      return null;
    }

    const blocks = this.db
      .prepare(
        'SELECT id, start_time, end_time, label, note, remind_minutes, remind_paused, all_day, source FROM busy_blocks WHERE date = ? ORDER BY start_time ASC',
      )
      .all(date) as unknown as BlockRow[];
    const busyBlocks: BusyBlock[] = blocks.map((block) => ({
      id: block.id,
      start: block.start_time,
      end: block.end_time,
      label: block.label,
      note: block.note,
      remindMinutes: block.remind_minutes,
      remindPaused: block.remind_paused === 1,
      allDay: block.all_day === 1,
      source: block.source === 'calendar' ? 'calendar' : 'manual',
    }));

    return dayContextSchema.parse({
      date: row.date,
      dayType: row.day_type,
      busyBlocks,
      cycleOverride: row.cycle_override,
    });
  }

  async listRange(from: string, to: string): Promise<DayContext[]> {
    const rows = this.db
      .prepare('SELECT date FROM day_contexts WHERE date >= ? AND date <= ? ORDER BY date ASC')
      .all(from, to) as unknown as { date: string }[];
    const contexts: DayContext[] = [];
    for (const row of rows) {
      const context = await this.get(row.date);
      if (context !== null) {
        contexts.push(context);
      }
    }
    return contexts;
  }

  async save(context: DayContext): Promise<void> {
    const upsert = this.db.prepare(
      'INSERT OR REPLACE INTO day_contexts (date, day_type, cycle_override) VALUES (?, ?, ?)',
    );
    const clearBlocks = this.db.prepare('DELETE FROM busy_blocks WHERE date = ?');
    const insertBlock = this.db.prepare(
      'INSERT INTO busy_blocks (id, date, start_time, end_time, label, note, remind_minutes, remind_paused, all_day, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );

    this.db.exec('BEGIN');
    try {
      upsert.run(context.date, context.dayType, context.cycleOverride);
      clearBlocks.run(context.date);
      for (const block of context.busyBlocks) {
        insertBlock.run(
          block.id,
          context.date,
          block.start,
          block.end,
          block.label,
          block.note,
          block.remindMinutes,
          block.remindPaused ? 1 : 0,
          block.allDay ? 1 : 0,
          block.source,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
