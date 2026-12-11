import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema.js';

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  const columns = db.prepare('PRAGMA table_info(today_entries)').all() as { name: string }[];
  if (!columns.some((column) => column.name === 'skipped_at')) {
    db.exec('ALTER TABLE today_entries ADD COLUMN skipped_at TEXT');
  }
  if (!columns.some((column) => column.name === 'slot_ignored')) {
    db.exec('ALTER TABLE today_entries ADD COLUMN slot_ignored INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.some((column) => column.name === 'ai_reason')) {
    db.exec("ALTER TABLE today_entries ADD COLUMN ai_reason TEXT NOT NULL DEFAULT ''");
  }
  return db;
}
