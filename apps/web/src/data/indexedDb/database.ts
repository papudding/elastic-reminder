import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DayContext, Settings, Task, TodayEntry } from '@elastic-reminder/domain';

interface SettingsRecord {
  id: number;
  payload: Settings;
}

interface ElasticReminderDB extends DBSchema {
  tasks: { key: string; value: Task };
  todayEntries: { key: string; value: TodayEntry };
  dayContexts: { key: string; value: DayContext };
  settings: { key: number; value: SettingsRecord };
}

export type LocalDatabase = IDBPDatabase<ElasticReminderDB>;

const DB_NAME = 'elastic-reminder';
const DB_VERSION = 1;

export function openLocalDatabase(): Promise<LocalDatabase> {
  return openDB<ElasticReminderDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('todayEntries')) {
        db.createObjectStore('todayEntries', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('dayContexts')) {
        db.createObjectStore('dayContexts', { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'id' });
      }
    },
  });
}
