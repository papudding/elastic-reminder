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
describe('跳过次数阈值（FR-34）', () => {
  it('默认 4 次，可改', async () => {
    const harness = createHarness();

    expect((await harness.settingsService.getSettings()).skipSuggestThreshold).toBe(4);

    const updated = await harness.settingsService.updateSettings({ skipSuggestThreshold: 2 });
    expect(updated.skipSuggestThreshold).toBe(2);
  });

  it('超出范围被拒绝', async () => {
    const harness = createHarness();

    await expect(harness.settingsService.updateSettings({ skipSuggestThreshold: 0 })).rejects.toThrow();
    await expect(harness.settingsService.updateSettings({ skipSuggestThreshold: 31 })).rejects.toThrow();
  });
});
