# 子任务增减后父任务进度重算

- 日期：2026-12-17
- 状态：已实施（2026-12-17）

## 现象

今日卡片里，4 个子任务全部勾选后父任务进度是 100。再拆第 5 个子任务但不勾选，圆环仍是 100，而按「进度由子任务决定」应为 80。

同一张卡片的「完成」按钮只按 `progress < 100` 置灰（`apps/web/src/components/TodayCard.tsx:397`）。所以 100 时可以直接点完成，服务端 `completeEntry` 也只检查 `task.progress`，父任务会被归档，留下一个没勾的子任务。

## 复现

1. 新建任务，拆 4 个子任务，全部勾选 → 父进度 100。
2. 再拆第 5 个，不勾选 → 父进度仍是 100，期望 80。
3. 把这条父任务放进今日，点「完成」→ 直接归档成功，第 5 个子任务仍是「在库」。

用 `packages/domain/test/harness.ts` 写过临时用例验证：第 2 步返回 100（期望 80）；另外「3 个子任务勾 2 个（67）后撤销没动过的第 3 个」返回 67（期望 100）。两个用例都已删除，未留在仓库。

## 根因

父任务进度是派生值：

```ts
// packages/domain/src/rules/progress.ts:15
done / subtasks.length * 100   // done = status 为 done 或 archived
```

规则本身没问题。问题在于父任务进度是**存库的冗余值**，而只有两个入口会重算：

| 入口 | 子任务集合变化 | 是否重算父进度 |
| --- | --- | --- |
| `taskPoolService.createTask`（`addSubtask` 也走它） | +1 | **否** |
| `taskPoolService.removeSubtask` | −1 | **否** |
| `taskPoolService.deleteTask`（删除子任务） | −1 | **否** |
| `taskPoolService.toggleSubtask` | 勾选状态 | 是（`:184-191`） |
| `todayService.completeEntry`（子任务作为今日条目完成） | status → archived | 是（`:211`） |

第 1 步勾完 4 个时，`toggleSubtask` 把父进度写成 100。第 2 步 `addSubtask` 只插入子任务，父任务那一行没有任何写入，于是「分母 +1、分子不动」的结果没有落到库里。

写入链路：

```
POST /api/tasks/:id/subtasks
  → TaskPoolService.addSubtask
  → createTask: 只 tasks.insert(child)
  → 返回 child（不含 parent）
  → 前端 TodayPage.load() 重新拉数据
  → 读到的 parent.progress 仍是 100
  → ProgressRing 100，「完成」可用
```

## 修复方案

原则：**父进度只有一个算法 `deriveProgress`，所有改变子任务集合的写入口都走同一个重算函数。** 不在读取时动态计算，不改数据库结构，不改 HTTP 接口。

### 1. 抽出唯一的重算函数

新增 `packages/domain/src/services/parentProgress.ts`，从 `TodayService` 的私有方法（`todayService.ts:481`）搬出来给两个 service 共用：

```ts
export async function refreshParentProgress(
  tasks: TaskRepository,
  parentId: string,
  now: string,
  options: { whenNoSubtasks?: 'keep' | 'reset' } = {},
): Promise<Task | null> {
  const parent = await tasks.get(parentId);
  if (parent === null) return null;

  const children = await tasks.list({ parentId });
  const progress =
    children.length === 0
      ? (options.whenNoSubtasks === 'reset' ? 0 : parent.progress)
      : deriveProgress(parent, children);

  const updated = taskSchema.parse({
    ...parent,
    progress,
    updatedAt: now,
    lastTouchedAt: now,
  });
  await tasks.update(updated);
  return updated;
}
```

行为与现有 `toggleSubtask` 的父任务回写一致：进度、`updatedAt`、`lastTouchedAt` 都刷新。没有子任务时默认保留原进度；只有「撤销最后一个子任务」传 `reset`，避免留下一个来历不明的百分比。

### 2. 接上所有改子任务集合的入口

| 文件与方法 | 改动 |
| --- | --- |
| `taskPoolService.createTask`（`:39`） | `insert` 成功后，若 `parsed.parentId !== null`，调用 `refreshParentProgress`。`addSubtask` 和直接 `POST /api/tasks` 带 `parentId` 都覆盖。 |
| `taskPoolService.removeSubtask`（`:147`） | `remove` 成功后调用 `refreshParentProgress(..., { whenNoSubtasks: 'reset' })`。 |
| `taskPoolService.deleteTask`（`:92`） | 删除的是子任务（`task.parentId !== null`）时，删除后重算原父任务。删主任务时不用动。 |
| `taskPoolService.toggleSubtask`（`:184-191`） | 删掉内联的 6 行，改调共用函数。 |
| `todayService.completeEntry`（`:211`） | 改调共用函数，删掉私有 `refreshParentProgress` 和只给它用的 `deriveProgress` 导入。 |

`addSubtask` 本身不再单独重算，避免和 `createTask` 重两次。

### 3. 校正已经写坏的历史数据

只改代码不够：用户当前卡片已经停在 100，下一次勾选或拆分之前不会自己变。给 `TaskPoolService` 加一个幂等校正：

```ts
async reconcileSubtaskProgress(): Promise<number>
```

- `tasks.list()` 一次取出全部任务，按 `parentId` 分组。
- 对每个有子任务的父任务算 `deriveProgress`；与库里的值不同才 `update`。
- 只改 `progress`，**不碰** `updatedAt` / `lastTouchedAt`，免得补数据把「触动于」全部刷成今天。
- 返回修正条数。

在 `apps/server/src/index.ts` 的 `createContainer` 之后、`app.listen` 之前调用一次，并打印条数：

```ts
const repaired = await container.services.taskPool.reconcileSubtaskProgress();
if (repaired > 0) console.log(`父任务进度已按子任务校正：${repaired} 条`);
```

每次启动都跑，代价是一次全表读取；不一致才会写，重复执行返回 0。

### 4. 第二道防线（已实施）

`todayService.completeEntry` 在检查 `task.progress` 之后，如果任务有子任务，再确认子任务全部是 `done` / `archived`，否则抛 `ConflictError('还有子任务没勾完')`。

理由：进度是缓存，缓存可能被旧备份导入、手工改库或未来回归再次写坏；完成动作直接看子任务状态，才能保证「归档 = 真做完」。代价是完成父任务时多一次 `list({ parentId })` 查询。

### 5. Web 不需要改

两条拆分路径在成功后都已经重新拉数据：

- 今日卡片：`TodayPage.addSubtask`（`apps/web/src/pages/TodayPage.tsx:357-368`）里 `await load()`。
- 任务库卡片：`PoolTaskCard` 的「拆」按钮包在 `run()` 里（`apps/web/src/components/PoolTaskCard.tsx:163-171`），`run()` 成功后会调 `onChanged()`。

`TodayCard` 的本地进度在 `pendingProgress` 为 false 时会跟随 `task.progress`（`:85-90`），拆子任务前已 `flushProgress()`。服务端返回 80 后圆环和「完成」按钮会一起更新。

## 决策与边界

- **进度允许回退**：100 → 80 是子任务语义的必然结果。FR-03 的「只前进」约束的是手填进度；勾选/取消子任务本来就会让派生进度上下走（现有「取消勾选后进度回退」测试已确认）。
- **给 60% 的手填任务拆第一个子任务，进度变 0**：从有子任务那一刻起，进度就由子任务决定，60% 不再有存放位置。这是把原来「先保留 60，等第一次勾选才纠正」的隐性行为改成即时一致。
- **归档/冷冻父任务不在本次范围**：API 仍允许给归档任务拆子任务，校正后它的进度可能低于 100。要堵这个口，应在 `addSubtask` 拒绝 `archived` / `done` 父任务，另开一个改动。
- **并发窗口**：`TodayCard` 的 `flushProgress()` 与 `addSubtask` 是两个请求。极端情况下 `setProgress` 可能在子任务插入后把父进度又写回旧值。窗口很小，本次不引入事务；如果实测出现，再把「子任务插入 + 父进度重算」放进同一个 SQLite 事务。
- **不改** `deriveProgress` 的无子任务回退语义，不改 `taskSchema`，不改 HTTP 响应结构，不需要迁移脚本。

## 测试

领域层（`packages/domain/test/taskPoolService.test.ts`）：

1. 4 个子任务全勾完（100）后加第 5 个 → 父进度 80。
2. 2/3 完成（67）后撤销没动过的第 3 个 → 父进度 100。
3. 撤销唯一的子任务 → 父进度 0。
4. 手填 60 的任务加第一个子任务 → 父进度 0。
5. `deleteTask(子任务)` → 父进度重算。
6. 直接 `createTask({ parentId })`（模拟 `POST /api/tasks`）→ 父进度重算。
7. 原有 `toggleSubtask` 的两条测试保持通过。

校正（同文件或新文件）：

8. 库里造一条 4/5 完成但进度 100 的父任务，`reconcileSubtaskProgress()` 返回 1，进度变 80，`updatedAt` / `lastTouchedAt` 不变；再跑一次返回 0。

完成门槛（`packages/domain/test/todayService.test.ts`，若采纳第二道防线）：

9. 父任务 100、第 5 个子任务没勾 → `completeEntry` 抛 `ConflictError`；勾上第 5 个后可以完成并归档。

回归命令：

```bash
npm test
npm run typecheck
```

浏览器手动验收：

1. 4 个子任务全勾 → 100。
2. 拆第 5 个 → 圆环 80，「完成」置灰。
3. 勾第 5 个 → 100，「完成」可用，完成后归档。
4. 取消任一勾选 → 80。
5. 重启服务端后，之前已经写坏的卡片显示 80，而不是 100。

## 实施顺序

1. 先写领域层失败测试（第 1、2 条）。
2. 新增 `parentProgress.ts`，接上 `createTask`、`removeSubtask`、`deleteTask`、`toggleSubtask`、`completeEntry`。
3. 加 `reconcileSubtaskProgress` 和启动调用，补第 8 条测试。
4. 如采纳第二道防线，补第 9 条测试。
5. 跑全量测试与类型检查，浏览器手动验收。
6. 更新 `README.md` 的子任务说明和 `docs/prd-fr-map.md` 的 FR-02 / FR-23 状态。

## 不在本次范围

- 把父进度改成读取时实时计算（会牵动排序、抽取、统计、导出等所有 `task.progress` 消费方）。
- 导入旧备份后的即时校正（启动校正已覆盖；如需要可在 `POST /api/import` 后补一次）。
- 归档任务禁止拆子任务。
- SQLite 事务与并发写保护。
