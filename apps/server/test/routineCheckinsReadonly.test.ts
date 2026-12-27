import { describe, expect, it } from 'vitest';
import { StatsService, StaleGovernanceService, type Clock } from '@elastic-reminder/domain';
import { openDatabase } from '../src/db/database.js';
import { SqliteDayPlanRepository } from '../src/repositories/sqliteDayPlanRepository.js';
import { SqliteSettingsRepository } from '../src/repositories/sqliteSettingsRepository.js';
import { SqliteTaskRepository } from '../src/repositories/sqliteTaskRepository.js';

const NOW = new Date('2026-12-26T01:00:00.000Z');
const clock: Clock = { now: () => NOW };

function schemaSnapshot(db: ReturnType<typeof openDatabase>): string {
  const rows = db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
    .all();
  return JSON.stringify(rows);
}

describe('routineCheckins 只读集成（TC-29）', () => {
  it('读取前后 schema 与数据行不变，不新增表、列或索引', async () => {
    const db = openDatabase(':memory:');
    const timestamp = NOW.toISOString();
    db.prepare(
      `INSERT INTO tasks (id, title, kind, status, cycle, "order", last_touched_at, created_at, updated_at)
       VALUES ('task-r', '固定项', 'routine', 'today', 'daily', 1, ?, ?, ?)`,
    ).run(timestamp, timestamp, timestamp);
    db.prepare(
      `INSERT INTO today_entries (id, date, task_id, source, "order", completed_at, created_at)
       VALUES ('e-1', '2026-12-25', 'task-r', 'routine', 0, '2026-12-25T00:30:00.000Z', '2026-12-25T00:00:00.000Z')`,
    ).run();

    const tasks = new SqliteTaskRepository(db);
    const dayPlans = new SqliteDayPlanRepository(db);
    const settings = new SqliteSettingsRepository(db);
    const stale = new StaleGovernanceService({ tasks, settings, clock });
    const stats = new StatsService({ dayPlans, tasks, settings, stale });

    const schemaBefore = schemaSnapshot(db);
    const tablesBefore = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
    const taskRowsBefore = db.prepare('SELECT * FROM tasks').all();
    const entryRowsBefore = db.prepare('SELECT * FROM today_entries').all();

    const report = await stats.routineCheckins('2026-12-26', 7);

    expect(report.summaries[0]).toMatchObject({
      taskId: 'task-r',
      dueDays: 1,
      completedDays: 1,
      missedDays: 0,
      completionRate: 100,
      todayStatus: 'not_scheduled',
    });
    expect(schemaSnapshot(db)).toBe(schemaBefore);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()).toEqual(
      tablesBefore,
    );
    expect(db.prepare('SELECT * FROM tasks').all()).toEqual(taskRowsBefore);
    expect(db.prepare('SELECT * FROM today_entries').all()).toEqual(entryRowsBefore);
    db.close();
  });
});
