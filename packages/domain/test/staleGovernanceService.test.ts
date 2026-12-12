import { describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError } from '../src/index.js';
import { createHarness } from './harness.js';
import { OVER_YEAR, staleTask, TEN_DAYS, TWENTY_DAYS } from './helpers.js';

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

describe('inspect（任务库一次读齐）', () => {
  it('一次返回提醒和冷冻两批，与分开扫结果一致', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('over-year', OVER_YEAR));
    await harness.tasks.insert(staleTask('twenty', TWENTY_DAYS));
    await harness.tasks.insert(staleTask('ten', TEN_DAYS));

    const settings = await harness.settings.get();
    const report = await harness.stale.inspect();
    const remind = await harness.stale.listRemindCandidates();
    const freeze = await harness.stale.scanStale(settings.staleFreezeDays);

    expect(report.remind.map((task) => task.id)).toEqual(remind.map((task) => task.id));
    expect(report.freeze.map((task) => task.id)).toEqual(freeze.map((task) => task.id));
    expect(report.remind.map((task) => task.id)).toEqual(['over-year']);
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
describe('freezeStale 与解冻（FR-63）', () => {
  it('冷冻超过半年未触动的在库任务', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('over-half-year', OVER_YEAR));
    await harness.tasks.insert(staleTask('ten-days', TEN_DAYS));

    const frozen = await harness.stale.freezeStale();

    expect(frozen.map((task) => task.id)).toEqual(['over-half-year']);
    expect((await harness.tasks.get('over-half-year'))?.status).toBe('frozen');
    expect((await harness.tasks.get('ten-days'))?.status).toBe('pool');
  });

  it('冷冻不改最后触动时间', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('old', OVER_YEAR));

    const [frozen] = await harness.stale.freezeStale();

    expect(frozen?.lastTouchedAt).toBe(OVER_YEAR);
  });

  it('冷冻任务不再参与抽取与扫库', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('old', OVER_YEAR));
    await harness.stale.freezeStale();

    expect(await harness.stale.quarterlySweep()).toEqual([]);
    expect(await harness.draw.listCandidates()).toEqual([]);
  });

  it('解冻回库', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('old', OVER_YEAR));
    await harness.stale.freezeStale();

    const unfrozen = await harness.stale.unfreeze('old');

    expect(unfrozen.status).toBe('pool');
  });

  it('解冻非冷冻任务报错', async () => {
    const harness = createHarness();
    await harness.tasks.insert(staleTask('fresh', TEN_DAYS));

    await expect(harness.stale.unfreeze('fresh')).rejects.toThrow(ConflictError);
  });

  it('解冻不存在的任务报错', async () => {
    const harness = createHarness();

    await expect(harness.stale.unfreeze('missing')).rejects.toThrow(NotFoundError);
  });
});
