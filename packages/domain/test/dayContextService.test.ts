import { describe, expect, it } from 'vitest';
import { createHarness } from './harness.js';

const DATE = '2026-12-11';

describe('setCycleOverride（FR-34）', () => {
  it('写入覆盖后可读回', async () => {
    const harness = createHarness();

    const context = await harness.dayContext.setCycleOverride(DATE, 'weekend');

    expect(context.cycleOverride).toBe('weekend');
    expect((await harness.dayContext.getContext(DATE)).cycleOverride).toBe('weekend');
  });

  it('传 null 恢复跟随自然周几', async () => {
    const harness = createHarness();
    await harness.dayContext.setCycleOverride(DATE, 'daily');

    const context = await harness.dayContext.setCycleOverride(DATE, null);

    expect(context.cycleOverride).toBeNull();
  });

  it('覆盖后固定项按覆盖周期投放', async () => {
    const harness = createHarness();
    await harness.routines.createRoutine({ title: '周末跑步', kind: 'routine', cycle: 'weekend' });

    await harness.dayContext.setCycleOverride(DATE, 'weekend');
    const plan = await harness.routines.materializeForDate(DATE);

    expect(plan.entries).toHaveLength(1);
  });
});