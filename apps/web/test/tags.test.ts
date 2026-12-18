import { describe, expect, it } from 'vitest';
import { TAG_MAX_COUNT, TAG_MAX_LENGTH, type Task } from '@elastic-reminder/domain';
import { addTag, collectTagStats, matchesTagFilter, removeTag } from '../src/app/tags';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'a',
    parentId: null,
    title: '任务',
    note: '',
    kind: 'flexible',
    tags: [],
    weight: 'medium',
    progress: 0,
    status: 'pool',
    cycle: null,
    cycleWeekday: null,
    estimatedMinutes: null,
    fixedTime: null,
    order: 0,
    lastTouchedAt: '2026-12-11T00:00:00.000Z',
    lastRejectedAt: null,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

describe('collectTagStats', () => {
  it('按任务计数并去重，工作归一成 work', () => {
    const stats = collectTagStats([
      makeTask({ id: 'a', tags: ['work', '学习'] }),
      makeTask({ id: 'b', tags: ['学习', '学习'] }),
      makeTask({ id: 'c', tags: ['工作'] }),
    ]);

    expect(stats).toEqual([
      { tag: 'work', count: 2 },
      { tag: '学习', count: 2 },
    ]);
  });

  it('同一条任务里的重复只算一次', () => {
    expect(collectTagStats([makeTask({ tags: ['学习', '#学习'] })])).toEqual([
      { tag: '学习', count: 1 },
    ]);
  });

  it('按使用次数降序', () => {
    const stats = collectTagStats([
      makeTask({ id: 'a', tags: ['学习'] }),
      makeTask({ id: 'b', tags: ['学习'] }),
      makeTask({ id: 'c', tags: ['写作'] }),
    ]);

    expect(stats.map((stat) => stat.tag)).toEqual(['学习', '写作']);
  });
});

describe('matchesTagFilter', () => {
  it('没选标签时全部通过', () => {
    expect(matchesTagFilter(makeTask(), null)).toBe(true);
  });

  it('标签命中，且中文写法能匹配系统 key', () => {
    expect(matchesTagFilter(makeTask({ tags: ['work'] }), { kind: 'tag', tag: '工作' })).toBe(true);
    expect(matchesTagFilter(makeTask({ tags: ['personal'] }), { kind: 'tag', tag: '工作' })).toBe(false);
  });

  it('无标签只留 tags 为空的任务', () => {
    expect(matchesTagFilter(makeTask({ tags: [] }), { kind: 'untagged' })).toBe(true);
    expect(matchesTagFilter(makeTask({ tags: ['学习'] }), { kind: 'untagged' })).toBe(false);
  });
});

describe('addTag', () => {
  it('去空白与开头的 #', () => {
    expect(addTag([], '  # 学习  ')).toEqual({ tags: ['学习'], error: null });
  });

  it('重复标签静默忽略，中文与系统 key 视为同一个', () => {
    expect(addTag(['work'], '工作')).toEqual({ tags: ['work'], error: null });
  });

  it('最多 10 个标签', () => {
    const tags = Array.from({ length: TAG_MAX_COUNT }, (_, index) => `标签${index}`);
    expect(addTag(tags, '额外')).toEqual({
      tags,
      error: `最多 ${TAG_MAX_COUNT} 个标签`,
    });
  });

  it('单个标签最多 20 字', () => {
    expect(addTag([], 'x'.repeat(TAG_MAX_LENGTH + 1))).toEqual({
      tags: [],
      error: `标签最多 ${TAG_MAX_LENGTH} 字`,
    });
  });

  it('空白输入不改变标签', () => {
    expect(addTag(['学习'], '   ')).toEqual({ tags: ['学习'], error: null });
  });
});

describe('removeTag', () => {
  it('中文写法也能移除系统标签', () => {
    expect(removeTag(['work', '学习'], '工作')).toEqual(['学习']);
  });
});
