# 任务多标签与顶部标签筛选

- 日期：2026-12-18
- 状态：方案待评审；未开始实现
- 已确认的取舍：标签独立一行、单选筛选；工作 / 个人并入标签栏；保留状态筛选；列表取消分组改平铺

## 背景

任务库的 `tags` 字段已经是 `string[]`，SQLite 里存 JSON 数组，领域模型、聊天动作、外部接口都能接收多个标签。问题在界面：

- `TaskFormFields` 只给「工作 / 个人」两个固定按钮，用户加不了自定义标签；
- `PoolPage` 的 `PoolFilter` 把 `work` / `personal` 写死，列表还按这两个标签分成「工作 / 个人 / 未分类」三组；
- 标签只作为卡片上的一行小字，不能拿来快速筛选。

结果是数据层支持多标签，用户实际只能给任务打两个标签。

## 目标

1. 任务可自由添加多个标签（最多 10 个，单个最多 20 字），任务库新增、卡片编辑、快速加任务三个入口一致。
2. 任务库顶部显示一行去重后的标签，带任务数；点标签只看该类，再点取消。
3. 标签筛选与搜索、状态筛选可以叠加。
4. 旧数据里的「工作 / 个人」继续可用，显示不变。

## 非目标

- 不做标签重命名、删除、颜色、层级、标签管理页。
- 不做多标签同时筛选；本次是单选。
- 不改抽取比例（FR-16）和节奏统计（FR-71）的算法；`work` / `personal` 仍是系统标签。
- 不改数据库表结构，不需要迁移，`SCHEMA_VERSION` 不动。
- 不改子任务的标签编辑入口；子任务仍只从聊天动作或外部接口带标签。

## 决策

### 1. 标签口径

- 自由标签：除系统标签外，任何非空字符串都可以作为标签。
- 系统标签：`work` / `personal` 继续作为抽取比例和节奏统计的键；界面显示「工作 / 个人」。
- 输入「工作」「个人」「Work」「PERSONAL」都归一到 `work` / `personal`，避免出现两个看起来一样的标签。
- 归一化规则（领域层统一执行）：
  - 去首尾空白；
  - 去掉开头的 `#`；
  - 连续空白折叠成一个空格；
  - 空标签丢弃；
  - 大小写不敏感去重，保留第一次出现的写法与顺序；
  - 单条最多 20 字，一条任务最多 10 个标签（与外部接口上限一致）。
- 写入入口用严格校验，超限报错；读库用宽松口径，历史数据超过 10 个也照常读，只去重，不因为标签卡住整条任务。

### 2. 顶部标签栏

位置：搜索框下方、状态筛选上方。

- 数据口径：当前状态筛选下可见的任务（`PoolFilter` 过滤后、关键词过滤前）。
- 每个标签只出现一次，按任务数降序；任务数相同按标签字符序。
- 标签显示 `#工作` / `#学习`，后面跟任务数。
- 单选：点一下选中，再点取消；选中时列表只显示带该标签的任务。
- 「无标签」作为独立筛选片，只在存在无标签任务时出现；它承担原「未分类」分组的作用。
- 切换状态筛选（全部 / 轻量 / 滞留 / 冷冻区 / 已归档）时清空已选标签，避免跨视图残留一个看不见的筛选。
- 选中的标签在数据变化后不存在时自动清空。

### 3. 列表结构

- 取消「工作 / 个人 / 未分类」三组折叠，改为平铺列表。
- 默认顺序沿用仓库顺序（`order`、创建时间）；「最久未触动在前」「季度扫库」排序不变。
- 归档视图仍只读，行为不变。
- 「未分类」不再作为分组标题，由顶部「无标签」筛选片承担。

### 4. 标签编辑

- 新增共用组件 `TagInput`，放进 `TaskFormFields`；任务库新增、卡片编辑、快速加任务都自动获得。
- 已选标签显示为可点的深色 chip，点一下移除。
- 输入框：回车、英文逗号、中文逗号、顿号都添加；输入框为空时按退格删最后一个；失焦时把没提交的文字也加上。
- 输入时显示库里已有标签的建议（最多 8 个），点一下直接加。
- 达到 10 个或单条超过 20 字时显示提示，不静默截断。
- 标签建议来自库内已有标签（按使用次数排序）；任务库用已加载的数据，快速加任务打开时拉一次。

### 5. 其他入口

- 卡片上的标签用统一 `tagLabel()` 显示；搜索同时匹配标签 key 和中文名。
- 聊天动作、外部接口、导入导出不需要改协议；领域层会在写入时归一化。
- 服务端仓储的 `tag` 筛选也做归一化，旧客户端传「工作」仍能命中 `work`。
- AI 解析提示词把 `tags：work / personal` 改成「自由标签数组，常用 work / personal」。

## 接口

领域层（`packages/domain/src/model/tags.ts`）：

```ts
export const TAG_MAX_LENGTH = 20;
export const TAG_MAX_COUNT = 10;

export function normalizeTag(raw: string): string | null;
export function normalizeTags(raw: readonly string[]): string[];
export function tagLabel(tag: string): string;

/** 写入入口：先校验单条，再去重，最后卡 10 个。 */
export const tagsInputSchema: ZodType<string[]>;
/** 读库：只归一化，不卡数量，历史数据照样读。 */
export const storedTagsSchema: ZodType<string[]>;
```

Web 纯函数（`apps/web/src/app/tags.ts`）：

```ts
export interface TagStat {
  tag: string;
  count: number;
}

export type TagFilter = { kind: 'tag'; tag: string } | { kind: 'untagged' };

export function collectTagStats(tasks: readonly Task[]): TagStat[];
export function matchesTagFilter(task: Task, filter: TagFilter | null): boolean;
export function addTag(
  tags: readonly string[],
  raw: string,
): { tags: string[]; error: string | null };
export function removeTag(tags: readonly string[], target: string): string[];
```

筛选类型：

```ts
export type PoolFilter = 'all' | 'light' | 'stale' | 'frozen' | 'archived';
```

组件接口：

```ts
interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
}

interface TaskFormFieldsProps {
  value: TaskDraft;
  onChange: (patch: Partial<TaskDraft>) => void;
  autoFocusTitle?: boolean;
  tagSuggestions?: string[];
}
```

## 数据流

1. 用户在 `TagInput` 里输入标签，`addTag()` 先归一化、去重、查上限，再通过 `onChange` 写回 `TaskDraft.tags`。
2. 保存时 `draftToCreateTaskInput` / `draftToUpdateTaskInput` 原样带上 `tags`。
3. 服务端 `createTaskInputSchema` / `updateTaskInputSchema` 再归一化一次并校验；`taskSchema` 负责读库时的宽松归一化。
4. `PoolPage` 拿到任务后，`collectTagStats(tasks)` 生成标签栏；点击标签写入 `tagFilter`，`visible` 先过状态筛选，再 `matchesTagFilter` 过标签，最后过关键词。
5. 编辑或新增后 `load()` 重新拉整页数据，标签栏和计数自动更新。

## 边界与错误

- 超过 10 个标签：表单提示「最多 10 个标签」，不写入。
- 单条超过 20 字：提示「标签最多 20 字」，不写入。
- 重复标签：静默忽略，输入框清空。
- 只输入 `#` 或空白：忽略。
- 旧数据 `tags: ['工作']`：读出来是 `work`，显示 `#工作`；按「工作」查询仍能命中，因为仓储筛选也归一化。
- 标签只存在于已归档任务：归档视图能看到并筛选；其他视图不显示该标签。
- 所有任务都没有标签：标签栏不显示；「无标签」筛选也不单独出现，因为选它等于「全部」。
- 历史任务超过 10 个标签：能正常读取和展示；表单会提示先删到 10 个以内，保存前必须回到上限内。

## 验收

- 新增任务，标签输入「学习」「写作」「工作」→ 保存后是 `['学习', '写作', 'work']`，卡片显示 `#学习 #写作 #工作`。
- 同一标签重复输入、大小写不同、带 `#`，只保留一个。
- 任务库顶部出现 `#工作 3` `#学习 2` 等去重标签；点「学习」只剩学习任务；再点恢复全部。
- 搜索「周报」+ 标签「工作」同时生效；清空搜索后标签筛选还在。
- 切到「已归档」再切回「全部」，已选标签已清空。
- 编辑任务删掉一个标签，保存后顶部标签和数量立即更新。
- 快速加任务能加标签，并看到库内已有标签建议。
- 旧任务带 `tags: ['工作']` 时仍显示 `#工作`，按工作筛选能命中。
- `npm test`、`npm run typecheck` 通过。

## 测试口径

- 领域层：归一化、去重、系统标签别名、长度与数量上限、读库宽松口径、创建入口归一化。
- Web 纯函数：标签统计与排序、单选 / 无标签筛选、添加与移除标签、上限提示。
- 现有 `poolFilter.test.ts` 去掉 work / personal 分支，补轻量 / 冷冻 / 归档断言。
- UI 交互没有组件测试环境，靠类型检查与浏览器手验：新增、编辑、快速加、标签栏、搜索叠加、归档切换。
