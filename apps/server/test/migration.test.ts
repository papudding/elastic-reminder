import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';

/** v4 的 tasks 表：CHECK 只允许三种周期，也没有 cycle_weekday 列。 */
const OLD_TASKS_SQL = `
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('flexible', 'routine')),
  tags TEXT NOT NULL DEFAULT '[]',
  weight TEXT NOT NULL DEFAULT 'medium' CHECK (weight IN ('light', 'medium', 'heavy')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'pool' CHECK (status IN ('pool', 'today', 'done', 'archived', 'frozen')),
  cycle TEXT CHECK (cycle IN ('daily', 'weekday', 'weekend')),
  estimated_minutes INTEGER,
  "order" INTEGER NOT NULL DEFAULT 0,
  last_touched_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);`;

const OLD_ROW_SQL = `
INSERT INTO tasks (id, parent_id, title, note, kind, tags, weight, progress, status, cycle, estimated_minutes, "order", last_touched_at, created_at, updated_at, archived_at)
VALUES ('old-1', NULL, '老任务', '', 'flexible', '[]', 'medium', 0, 'pool', NULL, NULL, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL);`;

describe('FR-75 老库迁移', () => {
  it('重建 tasks 表：老数据保留，weekly 与 cycle_weekday 可写', () => {
    const dir = mkdtempSync(join(tmpdir(), 'elastic-migrate-'));
    const path = join(dir, 'db.sqlite');
    const old = new DatabaseSync(path);
    old.exec(OLD_TASKS_SQL);
    old.exec(OLD_ROW_SQL);
    old.close();

    const db = openDatabase(path);
    const kept = db.prepare('SELECT id, title, cycle_weekday FROM tasks').all();
    expect(kept).toEqual([{ id: 'old-1', title: '老任务', cycle_weekday: null }]);

    db.prepare(
      `INSERT INTO tasks (id, parent_id, title, note, kind, tags, weight, progress, status, cycle, cycle_weekday, estimated_minutes, "order", last_touched_at, created_at, updated_at, archived_at)
       VALUES ('new-1', NULL, '下班跑步', '', 'routine', '[]', 'medium', 0, 'pool', 'weekly', 3, NULL, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL)`,
    ).run();
    const weekly = db.prepare("SELECT cycle, cycle_weekday FROM tasks WHERE id = 'new-1'").get();
    expect(weekly).toEqual({ cycle: 'weekly', cycle_weekday: 3 });
    db.close();
  });

  it('FR-73：老库的 today_entries 补上 suggested_* 两列，老条目留空', () => {
    const dir = mkdtempSync(join(tmpdir(), 'elastic-migrate-'));
    const path = join(dir, 'db.sqlite');
    const old = new DatabaseSync(path);
    old.exec(`
CREATE TABLE today_entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  task_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('routine', 'draw', 'manual')),
  "order" INTEGER NOT NULL DEFAULT 0,
  slot_start TEXT,
  slot_end TEXT,
  completed_at TEXT,
  skipped_at TEXT,
  slot_ignored INTEGER NOT NULL DEFAULT 0,
  ai_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);`);
    old.exec(
      `INSERT INTO today_entries (id, date, task_id, source, "order", slot_start, slot_end, created_at)
       VALUES ('e1', '2026-01-01', 'gone', 'draw', 0, '09:00', '09:30', '2026-01-01T00:00:00.000Z')`,
    );
    old.close();

    const db = openDatabase(path);
    const row = db.prepare('SELECT suggested_start, suggested_end FROM today_entries WHERE id = ?').get('e1');
    expect(row).toEqual({ suggested_start: null, suggested_end: null });
    db.close();
  });

  it('老库的 today_entries 补上 closed_at 列，老条目留空', () => {
    const dir = mkdtempSync(join(tmpdir(), 'elastic-migrate-'));
    const path = join(dir, 'db.sqlite');
    const old = new DatabaseSync(path);
    old.exec(`
CREATE TABLE today_entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  task_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('routine', 'draw', 'manual')),
  "order" INTEGER NOT NULL DEFAULT 0,
  slot_start TEXT,
  slot_end TEXT,
  suggested_start TEXT,
  suggested_end TEXT,
  completed_at TEXT,
  skipped_at TEXT,
  slot_ignored INTEGER NOT NULL DEFAULT 0,
  ai_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);`);
    old.exec(
      `INSERT INTO today_entries (id, date, task_id, source, "order", created_at)
       VALUES ('e2', '2026-01-01', 'gone', 'routine', 0, '2026-01-01T00:00:00.000Z')`,
    );
    old.close();

    const db = openDatabase(path);
    const columns = (db.prepare('PRAGMA table_info(today_entries)').all() as { name: string }[]).map(
      (column) => column.name,
    );
    expect(columns).toContain('closed_at');
    expect(db.prepare('SELECT closed_at FROM today_entries WHERE id = ?').get('e2')).toEqual({
      closed_at: null,
    });
    db.close();
  });

  it('固定时间：v6 老库补 fixed_time 列，老数据留空', () => {
    const dir = mkdtempSync(join(tmpdir(), 'elastic-migrate-'));
    const path = join(dir, 'db.sqlite');
    const old = new DatabaseSync(path);
    old.exec(`
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('flexible', 'routine')),
  tags TEXT NOT NULL DEFAULT '[]',
  weight TEXT NOT NULL DEFAULT 'medium' CHECK (weight IN ('light', 'medium', 'heavy')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'pool' CHECK (status IN ('pool', 'today', 'done', 'archived', 'frozen')),
  cycle TEXT CHECK (cycle IN ('daily', 'weekday', 'weekend', 'weekly')),
  cycle_weekday INTEGER CHECK (cycle_weekday IS NULL OR cycle_weekday BETWEEN 0 AND 6),
  estimated_minutes INTEGER,
  "order" INTEGER NOT NULL DEFAULT 0,
  last_touched_at TEXT NOT NULL,
  rejected_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);`);
    old.exec(
      `INSERT INTO tasks (id, parent_id, title, note, kind, tags, weight, progress, status, cycle, cycle_weekday, estimated_minutes, "order", last_touched_at, rejected_at, created_at, updated_at, archived_at)
       VALUES ('r1', NULL, '每天喝水', '', 'routine', '[]', 'light', 0, 'pool', 'daily', NULL, NULL, 0, '2026-01-01T00:00:00.000Z', NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL)`,
    );
    old.close();

    const db = openDatabase(path);
    const columns = (db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toContain('fixed_time');
    expect(db.prepare("SELECT fixed_time FROM tasks WHERE id = 'r1'").get()).toEqual({ fixed_time: null });
    db.prepare("UPDATE tasks SET fixed_time = '09:00' WHERE id = 'r1'").run();
    expect(db.prepare("SELECT fixed_time FROM tasks WHERE id = 'r1'").get()).toEqual({ fixed_time: '09:00' });
    db.close();
  });
});
