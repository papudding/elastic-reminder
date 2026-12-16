import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { SqliteSettingsRepository } from '../src/repositories/sqliteSettingsRepository.js';

describe('设置迁移：收官时间', () => {
  it('老设置里的 23:59 节点提为收官时间，并从回顾节点移除后写回', async () => {
    const db = openDatabase(':memory:');
    db.prepare('INSERT OR REPLACE INTO settings (id, payload) VALUES (1, ?)').run(
      JSON.stringify({
        reviewNodes: ['09:00', '14:00', '17:00', '23:59'],
        notificationsEnabled: true,
      }),
    );

    const settings = await new SqliteSettingsRepository(db).get();

    expect(settings.closingTime).toBe('23:59');
    expect(settings.reviewNodes).toEqual(['09:00', '14:00', '17:00']);
    const row = db.prepare('SELECT payload FROM settings WHERE id = 1').get() as { payload: string };
    expect((JSON.parse(row.payload) as { closingTime?: string }).closingTime).toBe('23:59');
    db.close();
  });
});
