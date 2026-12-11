import { describe, expect, it } from 'vitest';
import { createHarness } from './harness.js';
import { makeTask } from './helpers.js';

const OVER_YEAR = '2025-12-01T00:00:00.000Z';
const TEN_DAYS = '2026-12-01T00:00:00.000Z';
const TWENTY_DAYS = '2026-11-21T00:00:00.000Z';

function staleTask(id: string, lastTouchedAt: string, overrides = {}) {
  return makeTask({ id, title: id, kind: 'flexible', status: 'pool', lastTouchedAt, ...overrides });
}

describe('scanStale（FR-60）', () => {
  it('只识别在库弹性任务，排除固定项 / 今日 / 归档', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('old-pool', OVER_YEAR));
    await harness.tasks.insert(staleTask('old-routine', OVER_YEAR, { kind: 'routine', cycle: 'daily' }));
    await harness.tasks.insert(staleTask('old-today', OVER_YEAR, { status: 'today' }));
    await harness.tasks.insert(staleTask('old-archived', OVER_YEAR, { status: 'archived' }));
    await harness.tasks.insert(staleTask('recent', TEN_DAYS));

    const stale = await harness.stale.scanStale(365);

    expect(stale.map((task) => task.id)).toEqual(['old-pool']);
  });

  it('按最后触动时间从旧到新排序', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('newer', TWENTY_DAYS));
    await harness.tasks.insert(staleTask('older', OVER_YEAR));

    const stale = await harness.stale.scanStale(10);

    expect(stale.map((task) => task.id)).toEqual(['older', 'newer']);
  });

  it('恰好到阈值的天数算滞留', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('boundary', '2025-12-11T09:00:00.000Z'));

    const stale = await harness.stale.scanStale(365);

    expect(stale.map((task) => task.id)).toEqual(['boundary']);
  });
});

describe('listRemindCandidates（FR-61）', () => {
  it('默认按设置里的 365 天阈值', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('over-year', OVER_YEAR));
    await harness.tasks.insert(staleTask('twenty-days', TWENTY_DAYS));

    const candidates = await harness.stale.listRemindCandidates();

    expect(candidates.map((task) => task.id)).toEqual(['over-year']);
  });

  it('设置改小阈值后按新阈值识别', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ staleRemindDays: 10 });
    await harness.tasks.insert(staleTask('twenty-days', TWENTY_DAYS));

    const candidates = await harness.stale.listRemindCandidates();

    expect(candidates.map((task) => task.id)).toEqual(['twenty-days']);
  });
});

describe('quarterlySweep（FR-62）', () => {
  it('返回全部在库弹性任务，最久未触动的在前', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('recent', TEN_DAYS));
    await harness.tasks.insert(staleTask('older', OVER_YEAR));
    await harness.tasks.insert(staleTask('in-today', TWENTY_DAYS, { status: 'today' }));

    const sweep = await harness.stale.quarterlySweep();

    expect(sweep.map((task) => task.id)).toEqual(['older', 'recent']);
  });
});