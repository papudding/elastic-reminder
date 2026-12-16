import { describe, expect, it } from 'vitest';
import { migrateSettings, settingsSchema } from '../src/index.js';
import { createHarness } from './harness.js';

describe('收官时间设置（FR-53）', () => {
  it('默认收官时间是 22:00，回顾节点只剩 09/14/17', () => {
    const settings = settingsSchema.parse({});

    expect(settings.closingTime).toBe('22:00');
    expect(settings.reviewNodes).toEqual(['09:00', '14:00', '17:00']);
  });

  it('老设置的 23:59 节点迁移成收官时间，并从回顾节点里移除', () => {
    const { settings, migrated } = migrateSettings({
      reviewNodes: ['09:00', '14:00', '17:00', '23:59'],
    });

    expect(migrated).toBe(true);
    expect(settings.closingTime).toBe('23:59');
    expect(settings.reviewNodes).toEqual(['09:00', '14:00', '17:00']);
  });

  it('老默认的 22:00 节点迁移成收官时间', () => {
    const { settings } = migrateSettings({
      reviewNodes: ['09:00', '14:00', '17:00', '22:00'],
    });

    expect(settings.closingTime).toBe('22:00');
    expect(settings.reviewNodes).toEqual(['09:00', '14:00', '17:00']);
  });

  it('已经有 closingTime 的设置原样保留', () => {
    const { settings, migrated } = migrateSettings({
      closingTime: '23:30',
      reviewNodes: ['09:00', '17:00'],
    });

    expect(migrated).toBe(false);
    expect(settings.closingTime).toBe('23:30');
    expect(settings.reviewNodes).toEqual(['09:00', '17:00']);
  });

  it('收官时间必须晚于最后一个回顾节点', async () => {
    const harness = createHarness();

    await expect(harness.settingsService.updateSettings({ closingTime: '16:00' })).rejects.toThrow('收官时间');
  });
});
