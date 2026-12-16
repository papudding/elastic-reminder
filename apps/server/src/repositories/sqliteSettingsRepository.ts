import type { DatabaseSync } from 'node:sqlite';
import { migrateSettings, type Settings, type SettingsRepository } from '@elastic-reminder/domain';

export class SqliteSettingsRepository implements SettingsRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  async get(): Promise<Settings> {
    const row = this.db.prepare('SELECT payload FROM settings WHERE id = 1').get() as unknown as
      | { payload: string }
      | undefined;
    const { settings, migrated } = migrateSettings(
      row === undefined ? {} : (JSON.parse(row.payload) as unknown),
    );
    if (migrated) {
      await this.save(settings);
    }
    return settings;
  }

  async save(settings: Settings): Promise<void> {
    this.db
      .prepare('INSERT OR REPLACE INTO settings (id, payload) VALUES (1, ?)')
      .run(JSON.stringify(settings));
  }
}
