# 任务多标签与顶部标签筛选 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任务支持自由多标签，任务库顶部按标签去重成行，点标签即可单选筛选。

**Architecture:** 领域层新增 `tags.ts` 统一标签归一化与校验，所有仓库读写都经过 `taskSchema`；Web 层新增纯函数 `collectTagStats` / `matchesTagFilter` 和 `TagInput` 组件；`PoolPage` 去掉写死的工作 / 个人筛选与分组，改为「状态筛选 + 派生标签栏 + 平铺列表」。

**Tech Stack:** React 19、TypeScript、Zod 4、Vitest、现有 HTTP 仓库与 SQLite；不新增依赖。

**Spec:** `docs/superpowers/specs/2026-12-18-task-multi-tag-design.md`

## Global Constraints

- 不改数据库表结构，`SCHEMA_VERSION` 保持 8；`tags` 继续存 JSON 数组。
- 不改抽取比例（FR-16）与节奏统计（FR-71）的算法；`work` / `personal` 仍是系统标签。
- 标签上限：单条 20 字，一条任务 10 个；写入严格校验，读库宽松。
- 标签归一化只在领域层实现一次，Web 只调用，不复制规则。
- 筛选为单选；不做多选、标签管理、颜色、层级。
- 界面文案用中文；提交信息沿用现有风格，例如 `feat(domain): ...`、`feat(web): ...`、`docs: ...`。
- 命令都在仓库根目录执行；Node 版本按 `package.json` 的 `>=22.5`。
- 当前工作区有与本计划无关的未提交改动（`routineOrder` 等）；每个任务只 `git add` 本任务列出的文件，不要 `git add -A`。
- 2026-12-18 基线：`npm test` 693 项通过、1 项跳过；本计划新增 23 项，预计 716 项通过。README 里的总数以最终输出为准。

---

## File Structure

| 文件 | 责任 |
| --- | --- |
| `packages/domain/src/model/tags.ts` | 新增：标签归一化、系统标签别名、长度 / 数量校验、显示名 |
| `packages/domain/src/model/task.ts` | 三个 schema 接入标签 schema |
| `packages/domain/src/model/index.ts` | 导出 `tags.ts` |
| `apps/server/src/repositories/sqliteTaskRepository.ts` | `tag` 筛选归一化，旧写法「工作」仍命中 |
| `packages/domain/test/fakes.ts` | 测试替身的 `tag` 筛选与 SQLite 对齐 |
| `packages/domain/test/tags.test.ts` | 新增：领域层标签规则测试 |
| `apps/web/src/app/tags.ts` | 新增：标签统计、标签筛选、增删标签纯函数 |
| `apps/web/test/tags.test.ts` | 新增：上述纯函数测试 |
| `apps/web/src/components/TagInput.tsx` | 新增：标签编辑器 |
| `apps/web/src/components/TaskFormFields.tsx` | 用 `TagInput` 替换写死的工作 / 个人按钮 |
| `apps/web/src/components/PoolTaskCard.tsx` | 统一标签显示，向下传标签建议 |
| `apps/web/src/components/QuickAddSheet.tsx` | 打开时拉一次库内标签做建议 |
| `apps/web/src/app/tasks.ts` | `PoolFilter` 去掉 work / personal，`matchesFilter` 只留状态维度 |
| `apps/web/test/poolFilter.test.ts` | 更新筛选断言 |
| `apps/web/src/pages/PoolPage.tsx` | 标签栏、单选筛选、平铺列表、去掉分组 |
| `apps/web/src/styles/global.css` | 标签编辑器 / 标签栏样式；删除废弃的分组样式 |
| `apps/server/src/ai/suggestionMap.ts` | 解析提示词说明标签可以自由填 |
| `README.md` | 用户可见行为与测试总数 |
| `docs/prd-fr-map.md` | FR-04 / FR-06 状态 |

---

### Task 1: 领域层统一标签口径

**Files:**
- Create: `packages/domain/src/model/tags.ts`
- Create: `packages/domain/test/tags.test.ts`
- Modify: `packages/domain/src/model/task.ts:1-3`, `:48`, `:93`, `:110`
- Modify: `packages/domain/src/model/index.ts`
- Modify: `apps/server/src/repositories/sqliteTaskRepository.ts:5`, `:136-139`
- Modify: `packages/domain/test/fakes.ts:1`, `:49-51`

**Interfaces:**
- Consumes: 无
- Produces:
  - `TAG_MAX_LENGTH: 20`
  - `TAG_MAX_COUNT: 10`
  - `normalizeTag(raw: string): string | null`
  - `normalizeTags(raw: readonly string[]): string[]`
  - `tagLabel(tag: string): string`
  - `tagsInputSchema`（严格，写入用）
  - `storedTagsSchema`（宽松，读库用）

- [ ] **Step 1: 写失败测试**

Create `packages/domain/test/tags.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
  normalizeTag,
  normalizeTags,
  tagLabel,
  tagsInputSchema,
} from '../src/model/tags.js';
import { createTaskInputSchema, taskSchema } from '../src/model/task.js';
import { makeTask } from './helpers.js';

describe('normalizeTag', () => {
  it('去掉空白与开头的 #，空白折叠', () => {
    expect(normalizeTag('  # 深度学习  ')).toBe('深度学习');
    expect(normalizeTag('深度   学习')).toBe('深度 学习');
  });

  it('工作 / 个人落到系统标签 key，大小写不敏感', () => {
    expect(normalizeTag('工作')).toBe('work');
    expect(normalizeTag('Personal')).toBe('personal');
    expect(normalizeTag('#WORK')).toBe('work');
  });

  it('空标签返回 null', () => {
    expect(normalizeTag('   ')).toBeNull();
    expect(normalizeTag('#')).toBeNull();
  });
});

describe('normalizeTags', () => {
  it('去重且保留第一次出现的写法与顺序', () => {
    expect(normalizeTags(['学习', '#学习', 'Study', 'study', '工作'])).toEqual(['学习', 'Study', 'work']);
  });

  it('可重复执行，结果不变', () => {
    const once = normalizeTags(['学习', '工作']);
    expect(normalizeTags(once)).toEqual(once);
  });
});

describe('tagLabel', () => {
  it('系统标签显示中文，自定义标签原样', () => {
    expect(tagLabel('work')).toBe('工作');
    expect(tagLabel('personal')).toBe('个人');
    expect(tagLabel('学习')).toBe('学习');
  });
});

describe('tagsInputSchema', () => {
  it('先去重再卡数量', () => {
    expect(tagsInputSchema.parse(['学习', '#学习', '工作'])).toEqual(['学习', 'work']);
  });

  it('最多 10 个标签', () => {
    const tags = Array.from({ length: TAG_MAX_COUNT + 1 }, (_, index) => `标签${index}`);
    const result = tagsInputSchema.safeParse(tags);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(`最多 ${TAG_MAX_COUNT} 个标签`);
    }
  });

  it('单个标签最多 20 字', () => {
    const result = tagsInputSchema.safeParse(['x'.repeat(TAG_MAX_LENGTH + 1)]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(`标签最多 ${TAG_MAX_LENGTH} 字`);
    }
  });
});

describe('taskSchema 读旧数据', () => {
  it('不因为标签超过 10 个或重复而读不出来', () => {
    const tags = Array.from({ length: 12 }, (_, index) => `标签${index}`).concat(['标签0']);
    const parsed = taskSchema.parse(makeTask({ tags }));
    expect(parsed.tags).toHaveLength(12);
  });
});

describe('createTaskInputSchema', () => {
  it('创建时规范化标签', () => {
    const input = createTaskInputSchema.parse({
      title: '写周报',
      kind: 'flexible',
      tags: ['#工作', 'work', 'Study', 'study'],
    });
    expect(input.tags).toEqual(['work', 'Study']);
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run:

```bash
npm test -- packages/domain/test/tags.test.ts
```

Expected: FAIL。Vitest 报找不到模块 `../src/model/tags.js`。

- [ ] **Step 3: 写标签模型**

Create `packages/domain/src/model/tags.ts`:

```ts
import { z } from 'zod';

/** 单个标签最多 20 字，一条任务最多 10 个标签，与外部接口的上限一致。 */
export const TAG_MAX_LENGTH = 20;
export const TAG_MAX_COUNT = 10;

/** 工作 / 个人是系统标签：存英文 key，界面显示中文。 */
export const SYSTEM_TAG_LABELS: Record<string, string> = {
  work: '工作',
  personal: '个人',
};

const SYSTEM_TAG_ALIASES: Record<string, string> = {
  工作: 'work',
  个人: 'personal',
  work: 'work',
  personal: 'personal',
};

/**
 * 标签统一口径：去首尾空白、去掉开头的 #、连续空白折叠成一个空格；
 * 工作 / 个人（含中英文写法）落到系统 key；空标签返回 null。
 */
export function normalizeTag(raw: string): string | null {
  const stripped = raw.trim().replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim();
  if (stripped === '') {
    return null;
  }
  const alias = SYSTEM_TAG_ALIASES[stripped] ?? SYSTEM_TAG_ALIASES[stripped.toLowerCase()];
  return alias ?? stripped;
}

/** 去重按大小写不敏感；保留第一次出现的写法与顺序。 */
export function normalizeTags(raw: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const tag = normalizeTag(item);
    if (tag === null) {
      continue;
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(tag);
  }
  return result;
}

/** 界面统一用中文名显示系统标签；自定义标签原样显示。 */
export function tagLabel(tag: string): string {
  return SYSTEM_TAG_LABELS[tag] ?? tag;
}

/** 写入入口：先校验单条，再去重，最后卡 10 个。 */
export const tagsInputSchema = z
  .array(
    z
      .string({ error: '标签需为文字' })
      .trim()
      .min(1, '标签不能为空')
      .max(TAG_MAX_LENGTH, `标签最多 ${TAG_MAX_LENGTH} 字`),
  )
  .transform(normalizeTags)
  .refine((tags) => tags.length <= TAG_MAX_COUNT, {
    message: `最多 ${TAG_MAX_COUNT} 个标签`,
  });

/** 读库：历史数据超过上限也照样读，只去重，不因为标签卡住整条任务。 */
export const storedTagsSchema = z.array(z.string()).transform(normalizeTags);
```

- [ ] **Step 4: 让任务 schema 使用标签 schema**

Modify `packages/domain/src/model/index.ts`，在 `common` 之后加一行：

```ts
export * from './tags.js';
```

Modify `packages/domain/src/model/task.ts`：

顶部 import 改成：

```ts
import { z } from 'zod';
import { hhmmSchema, isoTimestampSchema, localDateSchema } from './common.js';
import { storedTagsSchema, tagsInputSchema } from './tags.js';
```

`taskSchema` 里的 tags 行（当前第 48 行）：

```ts
  tags: storedTagsSchema.default([]),
```

`createTaskInputSchema` 里的 tags 行（当前第 93 行）：

```ts
  tags: tagsInputSchema.default([]),
```

`updateTaskInputSchema` 里的 tags 行（当前第 110 行）：

```ts
  tags: tagsInputSchema.optional(),
```

- [ ] **Step 5: 仓储筛选与测试替身也归一化**

Modify `apps/server/src/repositories/sqliteTaskRepository.ts`：

顶部 import 改成：

```ts
import {
  NotFoundError,
  normalizeTag,
  taskSchema,
  type Task,
  type TaskFilter,
  type TaskRepository,
} from '@elastic-reminder/domain';
```

`list()` 里的 tag 分支（当前第 136-139 行）改成：

```ts
    if (filter?.tag !== undefined) {
      conditions.push('EXISTS (SELECT 1 FROM json_each(tags) WHERE value = ?)');
      params.push(normalizeTag(filter.tag) ?? filter.tag);
    }
```

Modify `packages/domain/test/fakes.ts`：

顶部 import 改成：

```ts
import { normalizeTag, type Task } from '../src/model/index.js';
```

`list()` 里的 tag 分支改成：

```ts
    if (filter?.tag !== undefined) {
      const tag = normalizeTag(filter.tag);
      result = result.filter((task) => task.tags.some((item) => normalizeTag(item) === tag));
    }
```

- [ ] **Step 6: 跑领域与仓储测试，确认通过**

Run:

```bash
npm test -- packages/domain/test/tags.test.ts apps/server/test/repos.test.ts
```

Expected: PASS。标签测试 11 项通过；`repos.test.ts` 里「按 `tag=工作` 查询」仍然命中，因为写入与筛选都归一到 `work`。

- [ ] **Step 7: 类型检查**

Run:

```bash
npm run typecheck -w @elastic-reminder/domain
```

Expected: PASS，无 TypeScript 错误。

- [ ] **Step 8: 提交**

```bash
git add packages/domain/src/model/tags.ts packages/domain/src/model/task.ts packages/domain/src/model/index.ts packages/domain/test/tags.test.ts packages/domain/test/fakes.ts apps/server/src/repositories/sqliteTaskRepository.ts
git commit -m "feat(domain): 统一标签口径并支持自由多标签"
```

---

### Task 2: Web 标签统计与编辑纯函数

**Files:**
- Create: `apps/web/src/app/tags.ts`
- Create: `apps/web/test/tags.test.ts`

**Interfaces:**
- Consumes: `normalizeTag`、`tagLabel`、`TAG_MAX_COUNT`、`TAG_MAX_LENGTH`、`Task` from `@elastic-reminder/domain`
- Produces:
  - `TagStat { tag: string; count: number }`
  - `TagFilter = { kind: 'tag'; tag: string } | { kind: 'untagged' }`
  - `collectTagStats(tasks: readonly Task[]): TagStat[]`
  - `matchesTagFilter(task: Task, filter: TagFilter | null): boolean`
  - `addTag(tags: readonly string[], raw: string): { tags: string[]; error: string | null }`
  - `removeTag(tags: readonly string[], target: string): string[]`

- [ ] **Step 1: 写失败测试**

Create `apps/web/test/tags.test.ts`:

```ts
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
```

- [ ] **Step 2: 跑测试，确认失败**

Run:

```bash
npm test -- apps/web/test/tags.test.ts
```

Expected: FAIL。Vitest 报找不到模块 `../src/app/tags`。

- [ ] **Step 3: 写最小实现**

Create `apps/web/src/app/tags.ts`:

```ts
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
```

- [ ] **Step 4: 跑测试，确认通过**

Run:

```bash
npm test -- apps/web/test/tags.test.ts
```

Expected: PASS，12 项通过。

- [ ] **Step 5: 类型检查**

Run:

```bash
npm run build -w @elastic-reminder/domain
npm run typecheck -w @elastic-reminder/web
```

Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/app/tags.ts apps/web/test/tags.test.ts
git commit -m "feat(web): 增加标签统计与编辑辅助函数"
```

---

### Task 3: 标签编辑器接入所有任务表单

**Files:**
- Create: `apps/web/src/components/TagInput.tsx`
- Modify: `apps/web/src/components/TaskFormFields.tsx`（整体替换）
- Modify: `apps/web/src/components/PoolTaskCard.tsx:1-12`, `:35`, `:75-82`, `:95-101`
- Modify: `apps/web/src/components/QuickAddSheet.tsx:1-25`, `:39-45`
- Modify: `apps/web/src/styles/global.css`（`.chip` 区块后加计数样式；`select.input` 后加编辑器样式）

**Interfaces:**
- Consumes: `addTag`、`removeTag`（Task 2）；`tagLabel`、`TAG_MAX_COUNT`（Task 1）
- Produces:
  - `TagInput` 组件，props：`{ value: string[]; onChange: (tags: string[]) => void; suggestions?: string[] }`
  - `TaskFormFields` 新 prop：`tagSuggestions?: string[]`
  - `PoolTaskCard` 新 prop：`tagSuggestions?: string[]`

- [ ] **Step 1: 写标签编辑器**

Create `apps/web/src/components/TagInput.tsx`:

```tsx
import { useState } from 'react';
import { TAG_MAX_COUNT, tagLabel } from '@elastic-reminder/domain';
import { addTag, removeTag } from '../app/tags';

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
}

/** 标签编辑器：回车 / 逗号 / 顿号添加，退格删最后一个，点建议直接加。 */
export function TagInput({ value, onChange, suggestions = [] }: TagInputProps) {
  const [text, setText] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  function commit(raw: string): void {
    const result = addTag(value, raw);
    setHint(result.error);
    if (result.error === null) {
      setText('');
    }
    if (result.tags.length !== value.length) {
      onChange(result.tags);
    }
  }

  const keyword = text.trim();
  const lowered = keyword.toLowerCase();
  const available = suggestions
    .filter((tag) => !value.some((item) => item.toLowerCase() === tag.toLowerCase()))
    .filter(
      (tag) =>
        keyword === '' ||
        tagLabel(tag).toLowerCase().includes(lowered) ||
        tag.toLowerCase().includes(lowered),
    )
    .slice(0, 8);

  return (
    <div className="tag-editor">
      <div className="tag-editor-row">
        {value.map((tag) => (
          <button
            key={tag}
            type="button"
            className="chip chip-on tag-chip"
            aria-label={`移除标签 ${tagLabel(tag)}`}
            onClick={() => {
              onChange(removeTag(value, tag));
              setHint(null);
            }}
          >
            #{tagLabel(tag)}
            <span aria-hidden="true">×</span>
          </button>
        ))}
        <input
          className="tag-input"
          value={text}
          aria-label="添加标签"
          placeholder={value.length === 0 ? '输入标签，回车添加' : '再加一个'}
          onChange={(event) => {
            setText(event.target.value);
            setHint(null);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            commit(text);
            setFocused(false);
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' ||
              event.key === ',' ||
              event.key === '，' ||
              event.key === '、'
            ) {
              event.preventDefault();
              commit(text);
              return;
            }
            if (event.key === 'Backspace' && text === '' && value.length > 0) {
              onChange(value.slice(0, -1));
              setHint(null);
            }
          }}
        />
      </div>
      {(hint !== null || value.length > TAG_MAX_COUNT) && (
        <p className="tag-hint">
          {hint ?? `当前有 ${value.length} 个标签，保存前请删到 ${TAG_MAX_COUNT} 个以内`}
        </p>
      )}
      {(focused || keyword !== '') &&
        value.length < TAG_MAX_COUNT &&
        available.length > 0 && (
          <div className="tag-suggestions" role="group" aria-label="已有标签">
            {available.map((tag) => (
              <button
                key={tag}
                type="button"
                className="chip chip-sm"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange([...value, tag]);
                  setText('');
                  setHint(null);
                }}
              >
                #{tagLabel(tag)}
              </button>
            ))}
          </div>
        )}
    </div>
  );
}
```

- [ ] **Step 2: 替换表单里的固定标签按钮**

Replace all of `apps/web/src/components/TaskFormFields.tsx` with:

```tsx
import { TAG_MAX_COUNT, type TaskWeight } from '@elastic-reminder/domain';
import type { TaskDraft } from '../app/taskDraft';
import { TagInput } from './TagInput';

interface TaskFormFieldsProps {
  value: TaskDraft;
  onChange: (patch: Partial<TaskDraft>) => void;
  autoFocusTitle?: boolean;
  /** 库里已有的标签，按常用度排好；不传就不显示建议。 */
  tagSuggestions?: string[];
}

/** 新增与编辑共用同一套字段：任务库内联、快速加任务、卡片编辑都渲染这里。 */
export function TaskFormFields({
  value,
  onChange,
  autoFocusTitle = false,
  tagSuggestions = [],
}: TaskFormFieldsProps) {
  return (
    <>
      <input
        className="input"
        value={value.title}
        aria-label="任务标题"
        placeholder="想做什么？"
        autoFocus={autoFocusTitle}
        onChange={(event) => onChange({ title: event.target.value })}
      />

      <div className="field">
        <span>标签（最多 {TAG_MAX_COUNT} 个，回车添加）</span>
        <TagInput
          value={value.tags}
          suggestions={tagSuggestions}
          onChange={(tags) => onChange({ tags })}
        />
      </div>

      <div className="row">
        <span className="muted">轻重</span>
        <select
          className="input"
          value={value.weight}
          aria-label="轻重"
          onChange={(event) => onChange({ weight: event.target.value as TaskWeight })}
        >
          <option value="light">轻量</option>
          <option value="medium">中等</option>
          <option value="heavy">硬骨头</option>
        </select>
      </div>

      <label className="field">
        <span>备注</span>
        <input
          className="input"
          value={value.note}
          aria-label="任务备注"
          placeholder="可选"
          onChange={(event) => onChange({ note: event.target.value })}
        />
      </label>

      <label className="field">
        <span>链接</span>
        <input
          className="input"
          type="url"
          value={value.url}
          aria-label="任务链接"
          placeholder="https://"
          onChange={(event) => onChange({ url: event.target.value })}
        />
      </label>

      <label className="field">
        <span>截止日（可不填：那天才进清单，规划时优先排）</span>
        <div className="row">
          <input
            className="input"
            type="date"
            aria-label="约期日期"
            value={value.dueDate}
            onChange={(event) => onChange({ dueDate: event.target.value })}
          />
          <input
            className="input input-time"
            type="time"
            aria-label="约期时间"
            value={value.dueTime}
            disabled={value.dueDate === ''}
            onChange={(event) => onChange({ dueTime: event.target.value })}
          />
        </div>
      </label>

      <label className="field">
        <span>预估分钟（可不填）</span>
        <input
          className="input"
          type="number"
          min={1}
          value={value.estimate}
          placeholder="例如 30"
          onChange={(event) => onChange({ estimate: event.target.value })}
        />
      </label>
    </>
  );
}
```

- [ ] **Step 3: 卡片显示统一标签名并接收建议**

Modify `apps/web/src/components/PoolTaskCard.tsx`：

顶部 import 改成：

```tsx
import { tagLabel, toUserMessage, type Task, type TaskWeight } from '@elastic-reminder/domain';
```

props 接口加一行：

```tsx
  tagSuggestions?: string[];
```

函数签名改成：

```tsx
export function PoolTaskCard({
  task,
  subtasks,
  onChanged,
  readOnly = false,
  tagSuggestions = [],
}: PoolTaskCardProps) {
```

卡片头里的标签渲染（当前第 80-84 行）改成：

```tsx
        {task.tags.map((tag) => (
          <span key={tag} className="muted">
            #{tagLabel(tag)}
          </span>
        ))}
```

编辑态的表单（当前第 97-100 行）加 prop：

```tsx
        <TaskFormFields
          value={draft}
          tagSuggestions={tagSuggestions}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
        />
```

- [ ] **Step 4: 快速加任务拉一次库内标签**

Modify `apps/web/src/components/QuickAddSheet.tsx`：

顶部 import 改成：

```tsx
import { useEffect, useState, type FormEvent } from 'react';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';
import { collectTagStats } from '../app/tags';
import { draftToCreateTaskInput, emptyTaskDraft, type TaskDraft } from '../app/taskDraft';
import { TaskFormFields } from './TaskFormFields';
```

state 区加：

```tsx
  const [suggestions, setSuggestions] = useState<string[]>([]);
```

在 `if (!open) return null;` 之前加：

```tsx
  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    container.taskPool
      .listPool()
      .then((all) => {
        if (!cancelled) {
          setSuggestions(collectTagStats(all).map((stat) => stat.tag));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, container]);
```

表单加 prop：

```tsx
        <TaskFormFields
          value={draft}
          autoFocusTitle
          tagSuggestions={suggestions}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
        />
```

- [ ] **Step 5: 加样式**

Modify `apps/web/src/styles/global.css`。

在 `.chip:disabled` 规则后（当前第 388 行附近）加：

```css
.chip-count {
  margin-left: 6px;
  font-size: 11px;
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}

/* 放在 .chip 之后，避免基础 chip 的 min-height / padding 覆盖 */
.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 2px 9px;
  font-size: 12.5px;
}
```

在 `select.input` 规则后（当前第 292 行附近）加：

```css
/* ---------- 标签编辑器 ---------- */

.tag-editor {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
}

.tag-editor:focus-within {
  border-color: var(--ink);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.tag-editor-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.tag-input {
  flex: 1;
  min-width: 120px;
  min-height: 30px;
  padding: 2px 4px;
  border: none;
  background: transparent;
  font-size: 16px;
}

.tag-input:focus {
  outline: none;
}

.tag-hint {
  margin: 0;
  color: var(--danger);
  font-size: 12px;
}

.tag-suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
```

- [ ] **Step 6: 类型检查**

Run:

```bash
npm run build -w @elastic-reminder/domain
npm run typecheck -w @elastic-reminder/web
```

Expected: PASS。若报 `tagSuggestions` 未使用，检查 `PoolTaskCard` 是否把 prop 传给了 `TaskFormFields`。

- [ ] **Step 7: 浏览器里验一遍表单**

Run:

```bash
npm run dev
```

Expected: domain 先 build；server 在 `8787`，web 在 `5173`。打开 `http://localhost:5173`，进「任务库」。

1. 点「新增任务」，标题填「整理房间」。标签框输入「学习」回车 → 出现 `#学习×`；再输入「写作」回车 → 出现 `#写作×`；再输入「工作」回车 → 出现 `#工作×`。
2. 点 `#写作×` 移除，再输入「写作」加回来。输入一个已存在的「学习」回车 → 不新增第二个。
3. 点「保存」→ 卡片头显示 `#学习 #写作 #工作`。
4. 打开右下「加进库」，标签框聚焦 → 能看到库里已有标签建议；点一个建议 → 直接成为已选标签。
5. 编辑刚建的任务，删掉「学习」→ 保存后卡片只剩两个标签。

- [ ] **Step 8: 提交**

```bash
git add apps/web/src/components/TagInput.tsx apps/web/src/components/TaskFormFields.tsx apps/web/src/components/PoolTaskCard.tsx apps/web/src/components/QuickAddSheet.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 任务表单支持自由多标签"
```

---

### Task 4: 任务库标签栏与平铺列表

**Files:**
- Modify: `apps/web/src/app/tasks.ts:1-49`
- Modify: `apps/web/test/poolFilter.test.ts`
- Modify: `apps/web/src/pages/PoolPage.tsx:1-16`, `:18-80`, `:109-137`, `:254-282`, `:289-296`, `:335-367`, `:386-390`, `:418-469`
- Modify: `apps/web/src/styles/global.css:848-910`（删除分组样式），并在搜索区后加标签栏样式

**Interfaces:**
- Consumes: `collectTagStats`、`matchesTagFilter`、`TagFilter`（Task 2）；`tagLabel`（Task 1）
- Produces:
  - `PoolFilter = 'all' | 'light' | 'stale' | 'frozen' | 'archived'`
  - `matchesFilter(task, filter, staleIds)` 不再处理 work / personal

- [ ] **Step 1: 改筛选类型和测试**

Replace all of `apps/web/src/app/tasks.ts` with:

```ts
import type { Task } from '@elastic-reminder/domain';

export type PoolFilter = 'all' | 'light' | 'stale' | 'frozen' | 'archived';

export function groupChildren(tasks: Task[]): Record<string, Task[]> {
  const result: Record<string, Task[]> = {};
  for (const task of tasks) {
    if (task.parentId === null) {
      continue;
    }
    const list = result[task.parentId] ?? [];
    list.push(task);
    result[task.parentId] = list;
  }
  return result;
}

/** 撤销拆分：只给还没动过的子任务，动过的删掉会丢进度。 */
export function canRemoveSubtask(task: Task): boolean {
  return task.parentId !== null && task.status === 'pool' && task.progress === 0;
}

/** FR-06 / FR-93：按轻重、滞留、冷冻与归档筛选；归档只在归档视图里出现。 */
export function matchesFilter(task: Task, filter: PoolFilter, staleIds: Set<string>): boolean {
  if (filter === 'archived') {
    return task.status === 'archived';
  }
  if (task.status === 'archived') {
    return false;
  }
  if (filter === 'light') {
    return task.weight === 'light';
  }
  if (filter === 'stale') {
    return staleIds.has(task.id);
  }
  if (filter === 'frozen') {
    return task.status === 'frozen';
  }
  return task.status !== 'frozen';
}
```

Replace all of `apps/web/test/poolFilter.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import type { Task } from '@elastic-reminder/domain';
import { matchesFilter } from '../src/app/tasks';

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

const stale = new Set<string>();

describe('matchesFilter', () => {
  it('已归档筛选只留归档任务', () => {
    expect(matchesFilter(makeTask({ status: 'archived' }), 'archived', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'pool' }), 'archived', stale)).toBe(false);
    expect(matchesFilter(makeTask({ status: 'frozen' }), 'archived', stale)).toBe(false);
  });

  it('默认视图不含归档与冷冻', () => {
    expect(matchesFilter(makeTask({ status: 'pool' }), 'all', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'today' }), 'all', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'archived' }), 'all', stale)).toBe(false);
    expect(matchesFilter(makeTask({ status: 'frozen' }), 'all', stale)).toBe(false);
  });

  it('轻量与冷冻筛选照旧', () => {
    expect(matchesFilter(makeTask({ weight: 'light' }), 'light', stale)).toBe(true);
    expect(matchesFilter(makeTask({ weight: 'medium' }), 'light', stale)).toBe(false);
    expect(matchesFilter(makeTask({ status: 'frozen' }), 'frozen', stale)).toBe(true);
    expect(matchesFilter(makeTask({ status: 'pool' }), 'frozen', stale)).toBe(false);
  });
});
```

Run:

```bash
npm test -- apps/web/test/poolFilter.test.ts
```

Expected: PASS，3 项通过。此时 `PoolPage` 还在传 `'work'`，类型检查会失败；下一步一起改。

- [ ] **Step 2: 改 PoolPage 的导入与常量**

Modify `apps/web/src/pages/PoolPage.tsx`：

顶部 import 改成：

```tsx
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { tagLabel, toUserMessage, type Task } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { fetchPoolPage } from '../data/pageClient';
import { localDate } from '../app/format';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { useRefresh } from '../app/RefreshContext';
import { groupChildren, matchesFilter, type PoolFilter } from '../app/tasks';
import { collectTagStats, matchesTagFilter, type TagFilter } from '../app/tags';
import {
  draftToCreateTaskInput,
  emptyTaskDraft,
  type TaskDraft,
} from '../app/taskDraft';
import { PoolTaskCard } from '../components/PoolTaskCard';
import { TaskFormFields } from '../components/TaskFormFields';
```

把当前的 `FILTERS`、`GROUPS`、`TAG_LABEL` 三段（第 18-42 行）替换成：

```tsx
const FILTERS: { key: PoolFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'light', label: '轻量' },
  { key: 'stale', label: '滞留' },
  { key: 'frozen', label: '冷冻区' },
  { key: 'archived', label: '已归档' },
];
```

把 `matchesKeyword`（第 44-53 行）替换成：

```tsx
/** 标题、标签 key / 中文名、子任务标题都参与搜索，免得只记得子任务名就搜不到。 */
function matchesKeyword(task: Task, keyword: string, subtasks: Task[]): boolean {
  if (task.title.toLowerCase().includes(keyword)) {
    return true;
  }
  if (
    task.tags.some(
      (tag) =>
        tag.toLowerCase().includes(keyword) || tagLabel(tag).toLowerCase().includes(keyword),
    )
  ) {
    return true;
  }
  return subtasks.some((subtask) => subtask.title.toLowerCase().includes(keyword));
}
```

- [ ] **Step 3: 删掉分组折叠的本地存储代码**

Delete the `COLLAPSE_KEY`、`readCollapsed`、`writeCollapsed` 三段（当前第 55-80 行）。分组没了，折叠状态也没有意义。

- [ ] **Step 4: 改空状态文案与组件状态**

把 `EMPTY_TEXT` 替换成：

```tsx
const EMPTY_TEXT: Record<PoolFilter, string> = {
  all: '库里还没有任务',
  light: '没有轻量任务',
  stale: '没有滞留任务',
  frozen: '冷冻区是空的',
  archived: '还没有归档的任务',
};
```

在 state 区删除：

```tsx
  const [closedGroups, setClosedGroups] = useState<Set<string> | null>(readCollapsed);
```

加：

```tsx
  const [tagFilter, setTagFilter] = useState<TagFilter | null>(null);
```

- [ ] **Step 5: 计算标签栏、标签筛选与自动清理**

把当前的可见列表 / 分组计算（第 254-282 行，从 `const visible = ...` 到 `toggleGroup` 结束）整段替换成：

```tsx
  const visible = tasks.filter((task) => matchesFilter(task, filter, staleIds));
  if (filter === 'archived') {
    visible.sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
  } else if (sweepSort) {
    visible.sort((a, b) => a.lastTouchedAt.localeCompare(b.lastTouchedAt));
  }

  // 标签栏只看状态筛选后的任务；计数不受关键词影响，点一下就知道会剩下多少。
  const tagStats = collectTagStats(visible);
  const untaggedCount = visible.filter((task) => task.tags.length === 0).length;
  const tagSuggestions = collectTagStats(tasks).map((stat) => stat.tag);

  useEffect(() => {
    if (tagFilter === null) {
      return;
    }
    const exists =
      tagFilter.kind === 'untagged'
        ? visible.some((task) => task.tags.length === 0)
        : tagStats.some((stat) => stat.tag === tagFilter.tag);
    if (!exists) {
      setTagFilter(null);
    }
  }, [tagFilter, tagStats, visible]);

  function toggleTag(next: TagFilter): void {
    setTagFilter((current) => {
      if (current === null) {
        return next;
      }
      if (current.kind === 'untagged') {
        return next.kind === 'untagged' ? null : next;
      }
      return next.kind === 'tag' && current.tag === next.tag ? null : next;
    });
  }

  const keyword = query.trim().toLowerCase();
  const tagScoped = visible.filter((task) => matchesTagFilter(task, tagFilter));
  const matched =
    keyword === ''
      ? tagScoped
      : tagScoped.filter((task) => matchesKeyword(task, keyword, children[task.id] ?? []));
```

- [ ] **Step 6: 状态筛选加「清空标签」**

把「只看滞留」按钮的 `onClick` 改成：

```tsx
          <button
            type="button"
            className="btn"
            onClick={() => {
              setFilter('stale');
              setTagFilter(null);
            }}
          >
            只看滞留
          </button>
```

把筛选片按钮的 `onClick` 改成：

```tsx
            onClick={() => {
              setFilter(item.key);
              setTagFilter(null);
            }}
```

- [ ] **Step 7: 插入顶部标签栏**

在最近搜索块之后、筛选片 `<div className="row">` 之前插入：

```tsx
      {tagStats.length > 0 && (
        <div className="tag-bar" role="group" aria-label="按标签筛选">
          <span className="tag-bar-label">标签</span>
          {tagStats.map(({ tag, count }) => {
            const active = tagFilter !== null && tagFilter.kind === 'tag' && tagFilter.tag === tag;
            return (
              <button
                key={tag}
                type="button"
                className={active ? 'chip chip-sm chip-on' : 'chip chip-sm'}
                aria-pressed={active}
                onClick={() => toggleTag({ kind: 'tag', tag })}
              >
                #{tagLabel(tag)}
                <span className="chip-count">{count}</span>
              </button>
            );
          })}
          {untaggedCount > 0 && (
            <button
              type="button"
              className={tagFilter?.kind === 'untagged' ? 'chip chip-sm chip-on' : 'chip chip-sm'}
              aria-pressed={tagFilter?.kind === 'untagged'}
              onClick={() => toggleTag({ kind: 'untagged' })}
            >
              无标签
              <span className="chip-count">{untaggedCount}</span>
            </button>
          )}
        </div>
      )}
```

- [ ] **Step 8: 表单接收标签建议**

任务库新增表单加 prop：

```tsx
          <TaskFormFields
            value={draft}
            autoFocusTitle
            tagSuggestions={tagSuggestions}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          />
```

- [ ] **Step 9: 空状态与平铺列表**

把当前的空状态与分组渲染（第 420-469 行，从 `{visible.length === 0 && ...}` 到 `</section>` 前的最后一个 `)}`）替换成下面这段；`</section>` 本身保留：

```tsx
      {visible.length === 0 && <div className="empty-state">{EMPTY_TEXT[filter]}</div>}

      {visible.length > 0 && matched.length === 0 && (
        <div className="empty-state">
          {query.trim() === '' ? '这个标签下没有任务' : `没有匹配「${query.trim()}」的任务`}
          {query !== '' && (
            <button type="button" className="btn" onClick={() => setQuery('')}>
              清除搜索
            </button>
          )}
        </div>
      )}

      {matched.map((task) => (
        <PoolTaskCard
          key={task.id}
          task={task}
          subtasks={children[task.id] ?? []}
          readOnly={task.status === 'archived'}
          tagSuggestions={tagSuggestions}
          onChanged={() => {
            void load();
            bump();
          }}
        />
      ))}
```

- [ ] **Step 10: 加标签栏样式并删分组样式**

Modify `apps/web/src/styles/global.css`：

在 `.search-clear` 规则后（当前第 714 行附近）加：

```css
/* ---------- 任务库标签栏 ---------- */

.tag-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0 0 10px;
}

.tag-bar-label {
  margin-right: 2px;
  color: var(--muted);
  font-size: 12px;
  letter-spacing: 0.08em;
}
```

删除 `.group` 到 `.group:not([open]) > summary .group-hint::after` 整段（当前第 848-910 行）。这段只服务原来的三个折叠分组，已无引用。

- [ ] **Step 11: 跑测试与类型检查**

Run:

```bash
npm test -- apps/web/test/poolFilter.test.ts apps/web/test/tags.test.ts
npm run build -w @elastic-reminder/domain
npm run typecheck -w @elastic-reminder/web
```

Expected: 测试 15 项通过；TypeScript 无错误。重点检查没有残留的 `closedGroups`、`GROUPS`、`toggleGroup` 引用。

- [ ] **Step 12: 浏览器里验一遍标签栏**

Run:

```bash
npm run dev
```

Expected: 打开 `http://localhost:5173`，进「任务库」。

1. 顶部搜索框下方出现一行标签：`#工作 3`、`#学习 2`、`#写作 1`、`无标签 2`（数量以实际数据为准）。
2. 点 `#学习`：按钮变深色，列表只剩带「学习」的任务；再点一次，恢复全部。
3. 搜索框输入「周报」，保留 `#工作`：两个条件同时生效；清空搜索后 `#工作` 还在。
4. 点「已归档」：已选标签清空，标签栏换成归档任务里的标签；再点「全部」，标签栏回到在库任务。
5. 编辑一条任务删掉「学习」并保存：标签栏的 `#学习` 数量减一；如果这是最后一个，`#学习` 从标签栏消失。
6. 把最后一条无标签任务加上标签并保存：「无标签」筛选片消失。
7. 点「最久未触动在前」和「季度扫库」：排序照旧，标签筛选不被清掉。

- [ ] **Step 13: 提交**

```bash
git add apps/web/src/app/tasks.ts apps/web/test/poolFilter.test.ts apps/web/src/pages/PoolPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 任务库顶部标签栏与单选筛选"
```

---

### Task 5: 文档、提示词与全量回归

**Files:**
- Modify: `apps/server/src/ai/suggestionMap.ts:291`
- Modify: `README.md`（「今日完成确认」条目后、测试总数）
- Modify: `docs/prd-fr-map.md:12`, `:14`

**Interfaces:**
- Consumes: Task 1-4 的行为
- Produces: 无代码接口

- [ ] **Step 1: 更新 AI 解析提示词**

Modify `apps/server/src/ai/suggestionMap.ts`，把这一行：

```ts
    '- weight：light / medium / heavy；tags：work / personal；estimatedMinutes：正整数',
```

改成：

```ts
    '- weight：light / medium / heavy；tags：自由标签数组（常用 work / personal）；estimatedMinutes：正整数',
```

- [ ] **Step 2: 更新 README**

在「今日完成确认」条目后加一条：

```markdown
- **多标签与标签筛选**：任务可以加任意标签（最多 10 个，单条 20 字）；任务库搜索框下方按标签去重成行、带任务数，点一下只看该类，与搜索和状态筛选叠加。工作 / 个人仍是抽取比例用的系统标签，输入中文会自动落到 `work` / `personal`。
```

- [ ] **Step 3: 更新 FR 映射**

把 `docs/prd-fr-map.md` 的 FR-04 行改成：

```markdown
| FR-04 | P0 | `model/task.ts`（`tags` / `weight`）、`model/tags.ts`、快速加任务与编辑表单 | 已实现（自由多标签，最多 10 个、单条 20 字；工作 / 个人为系统标签） |
```

把 FR-06 行改成：

```markdown
| FR-06 | P1 | `ports/repositories.ts`（`TaskFilter`）、任务库筛选 chips 与顶部标签栏（含「已归档」视图与「放回库里」） | 已实现（状态筛选 + 派生标签栏单选，标签去重计数、可叠加搜索；「无标签」筛选；标签查询做归一化） |
```

- [ ] **Step 4: 跑全量测试**

Run:

```bash
npm test
```

Expected: 全部通过，预计 716 项通过、1 项跳过。记录输出里的实际总数。

- [ ] **Step 5: 更新 README 测试总数**

把「共 693 项」改成上一步输出的实际通过数（若与预计一致就是「共 716 项」）。

- [ ] **Step 6: 跑全量类型检查**

Run:

```bash
npm run typecheck
```

Expected: 所有 workspace 构建与类型检查通过。

- [ ] **Step 7: 提交**

```bash
git add apps/server/src/ai/suggestionMap.ts README.md docs/prd-fr-map.md
git commit -m "docs: 记录任务多标签与顶部标签筛选"
```

---

## 验收对照

| 需求 | 落点 | 验证 |
| --- | --- | --- |
| 任务支持多标签 | Task 1：领域 schema；Task 3：`TagInput` | 领域测试 + 浏览器第 1-3 步 |
| 标签去重 | Task 1 `normalizeTags`；Task 2 `collectTagStats` | 领域 / Web 单测 + 标签栏数量 |
| 顶部标签栏 | Task 4：`tagStats` / `.tag-bar` | 浏览器第 1-2 步 |
| 单选快速筛选 | Task 2 `matchesTagFilter`；Task 4 `toggleTag` | Web 单测 + 浏览器第 2 步 |
| 与搜索 / 状态叠加 | Task 4 `tagScoped` | 浏览器第 3-4 步 |
| 工作 / 个人不丢 | Task 1 别名与仓储归一化；Task 3 `tagLabel` | 领域 / 仓储测试 + 旧数据手验 |
| 上限提示 | Task 2 `addTag`；Task 3 `hint` | Web 单测 + 表单手验 |
| 不改表结构 / 抽取算法 | Global Constraints | `git diff` 审阅 |

## 自检记录

- 规格覆盖：目标 1-4 分别由 Task 1-4 落实；非目标明确排除。
- 占位符：没有 TBD / TODO；每个代码步骤都给了完整内容。
- 类型一致性：`TagFilter`、`TagStat`、`tagSuggestions`、`PoolFilter` 在前后任务中同名同形。
- 边界：旧数据超过 10 个标签走 `storedTagsSchema` 宽松读取；写入走 `tagsInputSchema` 严格校验。
