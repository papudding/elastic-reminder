import type { DatabaseSync } from 'node:sqlite';
import {
  NotFoundError,
  normalizeTag,
  taskSchema,
  type Task,
  type TaskFilter,
  type TaskRepository,
} from '@elastic-reminder/domain';

const COLUMNS =
  'id, parent_id, title, note, url, kind, tags, weight, progress, status, cycle, cycle_weekday, cycle_weekdays, estimated_minutes, fixed_time, category, due_date, due_time, overdue_count, overdue_counted_on, "order", last_touched_at, rejected_at, created_at, updated_at, archived_at';
const PLACEHOLDERS = COLUMNS.split(', ').map(() => '?').join(', ');
const UPDATE_SET =
  'parent_id = ?, title = ?, note = ?, url = ?, kind = ?, tags = ?, weight = ?, progress = ?, status = ?, cycle = ?, cycle_weekday = ?, cycle_weekdays = ?, estimated_minutes = ?, fixed_time = ?, category = ?, due_date = ?, due_time = ?, overdue_count = ?, overdue_counted_on = ?, "order" = ?, last_touched_at = ?, rejected_at = ?, created_at = ?, updated_at = ?, archived_at = ?';

interface TaskRow {
  id: string;
  parent_id: string | null;
  title: string;
  note: string;
  url: string | null;
  kind: string;
  tags: string;
  weight: string;
  progress: number;
  status: string;
  cycle: string | null;
  cycle_weekday: number | null;
  cycle_weekdays: string | null;
  estimated_minutes: number | null;
  fixed_time: string | null;
  category: string | null;
  due_date: string | null;
  due_time: string | null;
  overdue_count: number;
  overdue_counted_on: string | null;
  order: number;
  last_touched_at: string;
  rejected_at: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

function toTask(row: TaskRow): Task {
  return taskSchema.parse({
    id: row.id,
    parentId: row.parent_id,
    title: row.title,
    note: row.note,
    url: row.url,
    kind: row.kind,
    tags: JSON.parse(row.tags) as unknown,
    weight: row.weight,
    progress: row.progress,
    status: row.status,
    cycle: row.cycle,
    cycleWeekday: row.cycle_weekday,
    cycleWeekdays: row.cycle_weekdays === null ? [] : (JSON.parse(row.cycle_weekdays) as number[]),
    estimatedMinutes: row.estimated_minutes,
    fixedTime: row.fixed_time,
    category: row.category,
    dueDate: row.due_date,
    dueTime: row.due_time,
    overdueCount: row.overdue_count,
    overdueCountedOn: row.overdue_counted_on,
    order: row.order,
    lastTouchedAt: row.last_touched_at,
    lastRejectedAt: row.rejected_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  });
}

function toValues(task: Task): (string | number | null)[] {
  return [
    task.id,
    task.parentId,
    task.title,
    task.note,
    task.url ?? null,
    task.kind,
    JSON.stringify(task.tags),
    task.weight,
    task.progress,
    task.status,
    task.cycle,
    task.cycleWeekday,
    JSON.stringify(task.cycleWeekdays ?? []),
    task.estimatedMinutes,
    task.fixedTime,
    task.category ?? null,
    task.dueDate ?? null,
    task.dueTime ?? null,
    task.overdueCount ?? 0,
    task.overdueCountedOn ?? null,
    task.order,
    task.lastTouchedAt,
    task.lastRejectedAt,
    task.createdAt,
    task.updatedAt,
    task.archivedAt,
  ];
}

export class SqliteTaskRepository implements TaskRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  async get(id: string): Promise<Task | null> {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM tasks WHERE id = ?`).get(id) as unknown as
      | TaskRow
      | undefined;
    return row === undefined ? null : toTask(row);
  }

  async listByIds(ids: string[]): Promise<Task[]> {
    if (ids.length === 0) {
      return [];
    }
    const marks = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM tasks WHERE id IN (${marks})`)
      .all(...ids) as unknown as TaskRow[];
    return rows.map(toTask);
  }

  async list(filter?: TaskFilter): Promise<Task[]> {
    const conditions: string[] = [];
    const params: (string | number | null)[] = [];

    if (filter?.status !== undefined && filter.status.length > 0) {
      conditions.push(`status IN (${filter.status.map(() => '?').join(', ')})`);
      params.push(...filter.status);
    }
    if (filter?.kind !== undefined) {
      conditions.push('kind = ?');
      params.push(filter.kind);
    }
    if (filter?.tag !== undefined) {
      conditions.push('EXISTS (SELECT 1 FROM json_each(tags) WHERE value = ?)');
      params.push(normalizeTag(filter.tag) ?? filter.tag);
    }
    if (filter?.parentId !== undefined) {
      if (filter.parentId === null) {
        conditions.push('parent_id IS NULL');
      } else {
        conditions.push('parent_id = ?');
        params.push(filter.parentId);
      }
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM tasks ${where} ORDER BY "order" ASC, created_at ASC`)
      .all(...params) as unknown as TaskRow[];
    return rows.map(toTask);
  }

  async insert(task: Task): Promise<void> {
    this.db.prepare(`INSERT INTO tasks (${COLUMNS}) VALUES (${PLACEHOLDERS})`).run(...toValues(task));
  }

  async update(task: Task): Promise<void> {
    const result = this.db
      .prepare(`UPDATE tasks SET ${UPDATE_SET} WHERE id = ?`)
      .run(...toValues(task).slice(1), task.id);
    if (result.changes === 0) {
      throw new NotFoundError(`任务 ${task.id}`);
    }
  }

  async remove(id: string): Promise<void> {
    const result = this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw new NotFoundError(`任务 ${id}`);
    }
  }
}
