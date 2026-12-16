import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Settings } from '@elastic-reminder/domain';
import { createContainer } from '../src/container.js';
import { createNodeScheduler } from '../src/review/nodeScheduler.js';
import {
  createFileReviewRunStore,
  createMemoryReviewRunStore,
} from '../src/review/reviewRunStore.js';

const ALL_NODES = ['09:00', '14:00', '17:00', '22:00'];
const DATE = '2026-12-12';
const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'elastic-runs-'));
  temps.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function setup(reviewNodes: string[] = ALL_NODES, closingTime = '22:00') {
  const container = createContainer(':memory:');
  const current = await container.repositories.settings.get();
  await container.repositories.settings.save({
    ...current,
    reviewNodes,
    closingTime,
    notificationsEnabled: false,
  } satisfies Settings);
  return container;
}

describe('服务端回顾节点调度', () => {
  it('到点跑节点，并把当天节点记为已跑，不再重复', async () => {
    const container = await setup();
    const store = createMemoryReviewRunStore();
    const clock = { now: () => new Date(`${DATE}T09:05:00`) };
    const scheduler = createNodeScheduler({ container, store, clock, logger: () => undefined });

    const first = await scheduler.tick();
    expect(first?.ran).toBe(true);
    expect(await store.read(DATE)).toContain('09:00');

    expect(await scheduler.tick()).toBeNull();
  });

  it('没启用的节点不跑', async () => {
    const container = await setup(['22:00']);
    const store = createMemoryReviewRunStore();
    const clock = { now: () => new Date(`${DATE}T09:05:00`) };
    const scheduler = createNodeScheduler({ container, store, clock, logger: () => undefined });

    expect(await scheduler.tick()).toBeNull();
    expect(await store.read(DATE)).toEqual([]);
  });

  it('启动补跑最近的过期节点，并把它之前的节点一并记为已跑', async () => {
    const container = await setup();
    const store = createMemoryReviewRunStore();
    const clock = { now: () => new Date(`${DATE}T23:59:00`) };
    const scheduler = createNodeScheduler({ container, store, clock, logger: () => undefined });

    const result = await scheduler.tick();
    expect(result?.ran).toBe(true);
    expect(await store.read(DATE)).toEqual(ALL_NODES);
  });

  it('收官时间不在回顾节点里，也会在 23:59 单独触发收官', async () => {
    const container = await setup(['09:00', '14:00', '17:00'], '23:59');
    const routine = await container.services.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });
    await container.services.dailyFlow.openDay(DATE);
    const store = createMemoryReviewRunStore();
    await store.mark(DATE, ['09:00', '14:00', '17:00']);

    const early = createNodeScheduler({
      container,
      store,
      clock: { now: () => new Date(`${DATE}T22:00:00`) },
      logger: () => undefined,
    });
    expect(await early.tick()).toBeNull();

    const late = createNodeScheduler({
      container,
      store,
      clock: { now: () => new Date(`${DATE}T23:59:00`) },
      logger: () => undefined,
    });
    const result = await late.tick();

    expect(result?.ran).toBe(true);
    expect(await store.read(DATE)).toContain('23:59');
    expect((await container.services.today.getToday(DATE)).some((item) => item.task.id === routine.id)).toBe(false);
  });

  it('跑过的记录写进文件，换一个调度器也不重跑', async () => {
    const dir = await tempDir();
    const path = join(dir, 'review-runs.json');
    const container = await setup();
    const clock = { now: () => new Date(`${DATE}T09:05:00`) };

    const first = createNodeScheduler({
      container,
      store: createFileReviewRunStore(path),
      clock,
      logger: () => undefined,
    });
    await first.tick();

    const second = createNodeScheduler({
      container,
      store: createFileReviewRunStore(path),
      clock,
      logger: () => undefined,
    });
    expect(await second.tick()).toBeNull();
  });

  it('坏掉的记录文件当成没跑过，不让调度器崩', async () => {
    const dir = await tempDir();
    const path = join(dir, 'review-runs.json');
    await writeFile(path, '不是 JSON', 'utf8');
    const store = createFileReviewRunStore(path);

    expect(await store.read(DATE)).toEqual([]);
    await store.mark(DATE, ['09:00']);
    expect(await store.read(DATE)).toEqual(['09:00']);
  });
});
