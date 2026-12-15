export const SCHEMA_VERSION = 8;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  url TEXT,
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
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_kind ON tasks(kind);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_last_touched ON tasks(last_touched_at);

-- 固定项的到点提醒账本：一次提醒一轮，确认后不再响，5 次没确认记作这轮没开始。
CREATE TABLE IF NOT EXISTS routine_acks (
  entry_id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  task_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'abandoned')),
  confirmed_at TEXT,
  abandoned_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_routine_acks_date ON routine_acks(date);

-- 约期提前提醒的账本：按 (日期, 任务) 去重，重启补跑也只推一次。
CREATE TABLE IF NOT EXISTS due_notices (
  date TEXT NOT NULL,
  task_id TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (date, task_id)
);

-- 约期次日的晨报：按（被统计的那一天）去重，同一天只推一条。
CREATE TABLE IF NOT EXISTS due_digests (
  date TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  sent_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS today_entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('routine', 'draw', 'manual')),
  "order" INTEGER NOT NULL DEFAULT 0,
  slot_start TEXT,
  slot_end TEXT,
  suggested_start TEXT,
  suggested_end TEXT,
  completed_at TEXT,
  skipped_at TEXT,
  closed_at TEXT,
  slot_ignored INTEGER NOT NULL DEFAULT 0,
  ai_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_today_entries_date ON today_entries(date);

CREATE TABLE IF NOT EXISTS day_contexts (
  date TEXT PRIMARY KEY,
  day_type TEXT NOT NULL CHECK (day_type IN ('workday', 'weekend')),
  cycle_override TEXT CHECK (cycle_override IN ('daily', 'weekday', 'weekend'))
);

CREATE TABLE IF NOT EXISTS busy_blocks (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL REFERENCES day_contexts(date) ON DELETE CASCADE,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  remind_minutes INTEGER,
  remind_paused INTEGER NOT NULL DEFAULT 0,
  all_day INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS idx_busy_blocks_date ON busy_blocks(date);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT NOT NULL
);
`;
