import { describe, expect, it } from 'vitest';
import { createHarness } from './harness.js';

describe('updateSettings 标签比例（FR-16）', () => {
  it('比例写入设置并可读回', async () => {
    const harness = createHarness();

    const next = await harness.settingsService.updateSettings({
      workdayTagRatio: { work: 0.5, personal: 0.5 },
    });

    expect(next.workdayTagRatio).toEqual({ work: 0.5, personal: 0.5 });
    expect((await harness.settingsService.getSettings()).workdayTagRatio.work).toBe(0.5);
  });

  it('比例超出 0～1 时给出中文提示', async () => {
    const harness = createHarness();

    await expect(
      harness.settingsService.updateSettings({ workdayTagRatio: { work: 1.5, personal: 0 } }),
    ).rejects.toThrow('比例需在 0～100% 之间');
  });
});