import {
  normalizeTag,
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
  type Task,
} from '@elastic-reminder/domain';

export interface TagStat {
  tag: string;
  count: number;
}

export type TagFilter = { kind: 'tag'; tag: string } | { kind: 'untagged' };

function sameTag(left: string, right: string): boolean {
  const a = normalizeTag(left);
  const b = normalizeTag(right);
  return a !== null && b !== null && a.toLowerCase() === b.toLowerCase();
}

/** 标签栏口径：每类任务算一次，按使用次数降序；次数相同按标签字符序。 */
export function collectTagStats(tasks: readonly Task[]): TagStat[] {
  const counts = new Map<string, TagStat>();
  for (const task of tasks) {
    const seen = new Set<string>();
    for (const raw of task.tags) {
      const tag = normalizeTag(raw);
      if (tag === null) {
        continue;
      }
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const stat = counts.get(key);
      if (stat === undefined) {
        counts.set(key, { tag, count: 1 });
      } else {
        stat.count += 1;
      }
    }
  }
  return [...counts.values()].sort(
    (a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0),
  );
}

export function matchesTagFilter(task: Task, filter: TagFilter | null): boolean {
  if (filter === null) {
    return true;
  }
  if (filter.kind === 'untagged') {
    return task.tags.length === 0;
  }
  return task.tags.some((tag) => sameTag(tag, filter.tag));
}

export interface AddTagResult {
  tags: string[];
  error: string | null;
}

/** 返回新数组；重复标签静默忽略，超长 / 超量返回提示文案。 */
export function addTag(tags: readonly string[], raw: string): AddTagResult {
  const tag = normalizeTag(raw);
  if (tag === null) {
    return { tags: [...tags], error: null };
  }
  if (tags.some((item) => sameTag(item, tag))) {
    return { tags: [...tags], error: null };
  }
  if (tag.length > TAG_MAX_LENGTH) {
    return { tags: [...tags], error: `标签最多 ${TAG_MAX_LENGTH} 字` };
  }
  if (tags.length >= TAG_MAX_COUNT) {
    return { tags: [...tags], error: `最多 ${TAG_MAX_COUNT} 个标签` };
  }
  return { tags: [...tags, tag], error: null };
}

export function removeTag(tags: readonly string[], target: string): string[] {
  return tags.filter((tag) => !sameTag(tag, target));
}
