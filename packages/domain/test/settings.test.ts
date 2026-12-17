import { describe, expect, it } from 'vitest';
import { migrateSettings, settingsSchema } from '../src/index.js';
import { createHarness } from './harness.js';

describe('收官时间设置（FR-53）', () => {
  it('默认收官时间是 22:00，回顾节点只剩 09/14/17', () => {
    const settings = settingsSchema.parse({});

    expect(settings.closingTime).toBe('22:00');
    expect(settings.reviewNodes).toEqual(['09:00', '14:00', '17:00']);
    expect(settings.taskRemindMinutes).toBe(10);
  });

  it('排布窗口默认工作日 17:00 收尾，周末 22:00 收尾', () => {
    const settings = settingsSchema.parse({});

    expect(settings.windowEndWorkday).toBe('17:00');
    expect(settings.windowEndWeekend).toBe('22:00');
  });

  it('排布终点可以改，但不能早于同一天的起点', async () => {
    const harness = createHarness();

    const next = await harness.settingsService.updateSettings({
      windowEndWorkday: '18:30',
      windowEndWeekend: '21:00',
    });
    expect(next.windowEndWorkday).toBe('18:30');
    expect(next.windowEndWeekend).toBe('21:00');

    await expect(
      harness.settingsService.updateSettings({ windowEndWorkday: '08:00' }),
    ).rejects.toThrow('工作日终点');
    await expect(
      harness.settingsService.updateSettings({ windowEndWeekend: '09:00' }),
    ).rejects.toThrow('周末终点');
  });

  it('任务开始提醒可以关掉，也可以改到提前 30 分钟', async () => {
    const harness = createHarness();

    expect((await harness.settingsService.updateSettings({ taskRemindMinutes: null })).taskRemindMinutes).toBeNull();
    expect((await harness.settingsService.updateSettings({ taskRemindMinutes: 30 })).taskRemindMinutes).toBe(30);
    await expect(harness.settingsService.updateSettings({ taskRemindMinutes: 121 })).rejects.toThrow('0～120');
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
