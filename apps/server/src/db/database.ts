import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema.js';

interface ColumnInfo {
  name: string;
}

const TASK_COLUMN_LIST = [
  'id',
  'parent_id',
  'title',
  'note',
  'kind',
  'tags',
  'weight',
  'progress',
  'status',
  'cycle',
  'cycle_weekday',
  'cycle_weekdays',
  'estimated_minutes',
  'fixed_time',
  'category',
  'due_date',
  'due_time',
  'overdue_count',
  'overdue_counted_on',
  '"order"',
  'last_touched_at',
  'rejected_at',
  'created_at',
  'updated_at',
  'archived_at',
] as const;

const TASK_COLUMNS = TASK_COLUMN_LIST.join(', ');

/** 与 schema.ts 的 tasks 表定义保持一致；FR-75 的老库重建会用到。 */
const TASKS_TABLE_SQL = `
CREATE TABLE tasks_next (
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
  cycle_weekdays TEXT,
  estimated_minutes INTEGER,
  fixed_time TEXT,
  category TEXT,
  due_date TEXT,
  due_time TEXT,
  overdue_count INTEGER NOT NULL DEFAULT 0,
  overdue_counted_on TEXT,
  "order" INTEGER NOT NULL DEFAULT 0,
  last_touched_at TEXT NOT NULL,
  rejected_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);`;

const TASK_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_kind ON tasks(kind);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_last_touched ON tasks(last_touched_at);
`;

function tableSql(db: DatabaseSync, name: string): string | null {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) as
    | { sql: string | null }
    | undefined;
  return row?.sql ?? null;
}

function taskColumns(db: DatabaseSync): string[] {
  return (db.prepare('PRAGMA table_info(tasks)').all() as unknown as ColumnInfo[]).map(
    (column) => column.name,
  );
}

/**
 * FR-75：老库的 CHECK 只允许三种周期，SQLite 改不了 CHECK，只能重建表。
 * 按官方「创建新表 → 复制 → 删旧表 → 改名」流程，重建期间关掉外键。
 */
function migrateTasksForWeekly(db: DatabaseSync): void {
  const sql = tableSql(db, 'tasks');
  if (sql === null) {
    return;
  }
  if (!sql.includes("'weekly'")) {
    // 老表缺的列一律用 NULL 顶位，重建后由 SCHEMA 与后续 ALTER 补。
    const present = new Set(taskColumns(db));
    const source = TASK_COLUMN_LIST.map((column) => {
      const bare = column.replaceAll('"', '');
      if (present.has(bare)) return column;
      // 重建表时新加的非空列要填默认值，否则 INSERT 会撞 NOT NULL。
      return bare === 'overdue_count' ? `0 AS ${column}` : `NULL AS ${column}`;
    }).join(', ');

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    db.exec(TASKS_TABLE_SQL);
    db.exec(`INSERT INTO tasks_next (${TASK_COLUMNS}) SELECT ${source} FROM tasks;`);
    db.exec('DROP TABLE tasks;');
    db.exec('ALTER TABLE tasks_next RENAME TO tasks;');
    db.exec('COMMIT;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(TASK_INDEXES_SQL);
    return;
  }
  if (!taskColumns(db).includes('cycle_weekday')) {
    db.exec('ALTER TABLE tasks ADD COLUMN cycle_weekday INTEGER');
  }
  if (!taskColumns(db).includes('rejected_at')) {
    // FR-70：负反馈时间，老库补一列即可，没有 CHECK 约束。
    db.exec('ALTER TABLE tasks ADD COLUMN rejected_at TEXT');
  }
  const busyColumns = (): string[] =>
    (db.prepare('PRAGMA table_info(busy_blocks)').all() as unknown as { name: string }[]).map((row) => row.name);
  for (const [column, ddl] of [
    ['note', "ALTER TABLE busy_blocks ADD COLUMN note TEXT NOT NULL DEFAULT ''"],
    ['remind_minutes', 'ALTER TABLE busy_blocks ADD COLUMN remind_minutes INTEGER'],
    ['remind_paused', 'ALTER TABLE busy_blocks ADD COLUMN remind_paused INTEGER NOT NULL DEFAULT 0'],
    ['all_day', 'ALTER TABLE busy_blocks ADD COLUMN all_day INTEGER NOT NULL DEFAULT 0'],
    ['source', "ALTER TABLE busy_blocks ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'"],
  ] as const) {
    if (!busyColumns().includes(column)) {
      db.exec(ddl);
    }
  }
  if (!taskColumns(db).includes('url')) {
    // 固定项的参考链接，老库补一列。
    db.exec('ALTER TABLE tasks ADD COLUMN url TEXT');
  }
  if (!taskColumns(db).includes('fixed_time')) {
    // 固定项的固定时间（HH:mm），老库补一列，没有 CHECK 约束。
    db.exec('ALTER TABLE tasks ADD COLUMN fixed_time TEXT');
  }
  if (!taskColumns(db).includes('category')) {
    // 固定项的分类，老库补一列。
    db.exec('ALTER TABLE tasks ADD COLUMN category TEXT');
  }
  if (!taskColumns(db).includes('cycle_weekdays')) {
    // 每周多选周几，老库补一列（JSON 数组）。
    db.exec('ALTER TABLE tasks ADD COLUMN cycle_weekdays TEXT');
  }
  if (!taskColumns(db).includes('due_date')) {
    // 约期：到期那天强制进清单，之前不参与抽取。
    db.exec('ALTER TABLE tasks ADD COLUMN due_date TEXT');
  }
  if (!taskColumns(db).includes('due_time')) {
    db.exec('ALTER TABLE tasks ADD COLUMN due_time TEXT');
  }
  if (!taskColumns(db).includes('overdue_count')) {
    db.exec('ALTER TABLE tasks ADD COLUMN overdue_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!taskColumns(db).includes('overdue_counted_on')) {
    db.exec('ALTER TABLE tasks ADD COLUMN overdue_counted_on TEXT');
  }
}

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  migrateTasksForWeekly(db);
  const columns = db.prepare('PRAGMA table_info(today_entries)').all() as { name: string }[];
  if (!columns.some((column) => column.name === 'skipped_at')) {
    db.exec('ALTER TABLE today_entries ADD COLUMN skipped_at TEXT');
  }
  if (!columns.some((column) => column.name === 'closed_at')) {
    db.exec('ALTER TABLE today_entries ADD COLUMN closed_at TEXT');
  }
  if (!columns.some((column) => column.name === 'slot_ignored')) {
    db.exec('ALTER TABLE today_entries ADD COLUMN slot_ignored INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.some((column) => column.name === 'ai_reason')) {
    db.exec("ALTER TABLE today_entries ADD COLUMN ai_reason TEXT NOT NULL DEFAULT ''");
  }
  // FR-73：老库没有「排布当时给的时段」，补两列即可，补齐前不参与习惯学习。
  if (!columns.some((column) => column.name === 'suggested_start')) {
    db.exec('ALTER TABLE today_entries ADD COLUMN suggested_start TEXT');
  }
  if (!columns.some((column) => column.name === 'suggested_end')) {
    db.exec('ALTER TABLE today_entries ADD COLUMN suggested_end TEXT');
  }
  return db;
}
