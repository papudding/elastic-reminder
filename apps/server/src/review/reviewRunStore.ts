import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const KEEP_DAYS = 14;

/** date -> 当天已在服务端跑过的回顾节点。 */
export type ReviewRuns = Record<string, string[]>;

export interface ReviewRunStore {
  read(date: string): Promise<string[]>;
  mark(date: string, nodes: string[]): Promise<void>;
}

function prune(runs: ReviewRuns, today: string): ReviewRuns {
  const cutoff = new Date(`${today}T00:00:00.000Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - KEEP_DAYS);
  const keepFrom = cutoff.toISOString().slice(0, 10);
  return Object.fromEntries(
    Object.entries(runs)
      .filter(([date]) => date >= keepFrom)
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .slice(0, KEEP_DAYS),
  );
}

/**
 * 节点跑过哪些天，落在 dataDir 的 JSON 里。
 * 只记「哪天跑过哪个节点」，不碰任务数据；重启后不会把同一个节点再跑一遍。
 */
export function createFileReviewRunStore(path: string): ReviewRunStore {
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<ReviewRuns> {
    try {
      const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
      if (typeof raw !== 'object' || raw === null) {
        return {};
      }
      return raw as ReviewRuns;
    } catch {
      return {};
    }
  }

  async function persist(runs: ReviewRuns): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.tmp`;
    await writeFile(temporary, JSON.stringify(runs, null, 2), 'utf8');
    await rename(temporary, path);
  }

  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    read: (date) => serial(async () => (await load())[date] ?? []),
    mark: (date, nodes) =>
      serial(async () => {
        if (nodes.length === 0) {
          return;
        }
        const runs = await load();
        const merged = [...new Set([...(runs[date] ?? []), ...nodes])].sort();
        await persist(prune({ ...runs, [date]: merged }, date));
      }),
  };
}

/** 测试与单次运行用：只放内存。 */
export function createMemoryReviewRunStore(): ReviewRunStore {
  const runs: ReviewRuns = {};
  return {
    read: async (date) => runs[date] ?? [],
    mark: async (date, nodes) => {
      runs[date] = [...new Set([...(runs[date] ?? []), ...nodes])].sort();
    },
  };
}
