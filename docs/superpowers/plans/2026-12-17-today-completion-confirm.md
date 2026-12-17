# 今日完成确认与撤销修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 弹性任务完成后不再显示无效的「撤销」；今日页在进度未满时先确认，确认后把进度补到 100 再完成。

**Architecture:** 在 Web 层新增纯函数 `canUndoCompletion` 与 `completeMode`，把「能不能撤销」和「完成按钮走哪条路」从 JSX 里拿出来测试。`TodayCard` 继续管理本地进度和防抖；点击完成时先 flush，再把进度未满的请求交给 `TodayPage`。`TodayPage` 用 `ConfirmDialog` 确认，确认后依次调用 `setProgress(100)` 和 `completeEntry`。有未勾完子任务的任务保持禁用，不做级联完成；即使父进度停在 100，只要有未勾子任务也挡住。

**Tech Stack:** React 19、TypeScript、Vitest、现有 domain services 与 HTTP 仓库；不新增依赖。

**Spec:** `docs/superpowers/specs/2026-12-17-today-completion-confirm.md`

## Global Constraints

- 不改 `rules/status.ts`、`todayService.completeEntry` 的签名和进度门槛；补满只发生在 Web 层。
- 只对没有子任务的弹性任务补满 100；有未勾完子任务的任务保持禁用。
- 固定项打卡与撤销逻辑不变；撤销按钮只对 `entry.source === 'routine'` 显示。
- 不新增依赖；沿用现有 `ConfirmDialog`、`TodayCard` 与按钮样式。
- UI 文案用中文；提交信息用现有风格，例如 `fix(web): ...`、`feat(web): ...`。
- 命令都在仓库根目录执行；Node 版本按 `package.json` 的 `>=22.5`。

---

## File Structure

| 文件 | 责任 |
| --- | --- |
| `apps/web/src/app/completion.ts` | 纯决策：能否撤销、完成按钮走哪条路 |
| `apps/web/test/completion.test.ts` | 上述纯函数的单测 |
| `apps/web/src/components/TodayCard.tsx` | 完成按钮的 disabled / 确认 / 直接完成三种状态；请求前 flush 本地进度 |
| `apps/web/src/pages/TodayPage.tsx` | 完成提示、确认框、补满 100 后完成、撤销入口 |
| `README.md` | 用户可见行为 |
| `docs/prd-fr-map.md` | FR-24 的实现状态 |

---

### Task 1: 修掉弹性任务完成后的无效撤销

**Files:**
- Create: `apps/web/src/app/completion.ts`
- Create: `apps/web/test/completion.test.ts`
- Modify: `apps/web/src/pages/TodayPage.tsx:80`, `:340-355`, `:747-753`

**Interfaces:**
- Consumes: `TodayEntrySource` from `@elastic-reminder/domain`
- Produces: `canUndoCompletion(source: TodayEntrySource): boolean`

- [ ] **Step 1: 写失败测试**

Create `apps/web/test/completion.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { canUndoCompletion } from '../src/app/completion';

describe('canUndoCompletion', () => {
  it('固定项打卡可以撤销', () => {
    expect(canUndoCompletion('routine')).toBe(true);
  });

  it('弹性任务完成后不给撤销', () => {
    expect(canUndoCompletion('draw')).toBe(false);
    expect(canUndoCompletion('manual')).toBe(false);
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run:

```bash
npm test -- apps/web/test/completion.test.ts
```

Expected: FAIL。Vitest 报找不到模块或 `canUndoCompletion` 未导出。

- [ ] **Step 3: 写最小实现**

Create `apps/web/src/app/completion.ts`:

```ts
import type { TodayEntrySource } from '@elastic-reminder/domain';

/** 只有固定项打卡可以撤销；弹性任务完成即归档，撤销会留下脏记录。 */
export function canUndoCompletion(source: TodayEntrySource): boolean {
  return source === 'routine';
}
```

- [ ] **Step 4: 跑测试，确认通过**

Run:

```bash
npm test -- apps/web/test/completion.test.ts
```

Expected: PASS，2 个用例通过。

- [ ] **Step 5: 改 TodayPage 的完成提示**

在 `apps/web/src/pages/TodayPage.tsx` 顶部补 import：

```ts
import { canUndoCompletion } from '../app/completion';
```

把 `doneNotice` 的 state 改成带 `canUndo`：

```ts
const [doneNotice, setDoneNotice] = useState<{
  entryId: string;
  title: string;
  canUndo: boolean;
} | null>(null);
```

在 `checkIn` 前加一个共用函数，并替换 `checkIn` 与 `undoCheckIn`：

```ts
function showDoneNotice(item: TodayItem, canUndo: boolean): void {
  setDoneNotice({
    entryId: item.entry.id,
    title: item.task.title,
    canUndo,
  });
  window.setTimeout(() => setDoneNotice(null), 8000);
}

const checkIn = (item: TodayItem): void => {
  void run(async () => {
    await container.today.completeEntry(date, item.entry.id);
    showDoneNotice(item, canUndoCompletion(item.entry.source));
  });
};

const undoCheckIn = (): void => {
  if (doneNotice === null || !doneNotice.canUndo) {
    return;
  }
  const entryId = doneNotice.entryId;
  setDoneNotice(null);
  void run(() => container.today.revertEntry(date, entryId));
};
```

把提示区改成按 `canUndo` 渲染：

```tsx
{doneNotice !== null && (
  <p className="notice">
    {doneNotice.canUndo ? '已打卡' : '已完成'}：{doneNotice.title}
    {doneNotice.canUndo && (
      <button type="button" className="btn btn-xs notice-undo" onClick={undoCheckIn}>
        撤销
      </button>
    )}
  </p>
)}
```

- [ ] **Step 6: 类型检查**

Run:

```bash
npm run typecheck -w @elastic-reminder/web
```

Expected: PASS，无 TypeScript 错误。

- [ ] **Step 7: 提交**

```bash
git add apps/web/src/app/completion.ts apps/web/test/completion.test.ts apps/web/src/pages/TodayPage.tsx
git commit -m "fix(web): 弹性任务完成后不再显示无效撤销"
```

---

### Task 2: 进度未满时确认并补满 100

**Files:**
- Modify: `apps/web/src/app/completion.ts`
- Modify: `apps/web/test/completion.test.ts`
- Modify: `apps/web/src/components/TodayCard.tsx`（props、完成按钮、请求函数）
- Modify: `apps/web/src/pages/TodayPage.tsx`（确认状态、确认框、完成调用、卡片 prop）

**Interfaces:**
- Consumes: `canUndoCompletion` from Task 1；`TodayItem` from domain
- Produces:
  - `type CompleteMode = 'direct' | 'confirm-fill' | 'blocked'`
  - `completeMode(progress: number, subtaskCount: number, unfinishedSubtaskCount: number): CompleteMode`
  - `TodayCard` 新 prop：`onRequestComplete: (progress: number) => void`

- [ ] **Step 1: 写失败测试**

在 `apps/web/test/completion.test.ts` 里把 import 改成：

```ts
import { canUndoCompletion, completeMode } from '../src/app/completion';
```

追加测试：

```ts
describe('completeMode', () => {
  it('进度满直接完成', () => {
    expect(completeMode(100, 0, 0)).toBe('direct');
  });

  it('进度未满且没有子任务，先确认再补满', () => {
    expect(completeMode(40, 0, 0)).toBe('confirm-fill');
    expect(completeMode(0, 0, 0)).toBe('confirm-fill');
  });

  it('有未勾完的子任务时挡住', () => {
    expect(completeMode(40, 2, 2)).toBe('blocked');
  });

  it('父进度停在 100 但还有未勾子任务，仍然挡住', () => {
    expect(completeMode(100, 1, 1)).toBe('blocked');
  });

  it('子任务全勾完、进度满时直接完成', () => {
    expect(completeMode(100, 2, 0)).toBe('direct');
  });

  it('子任务全勾完但进度没同步，不自动补满', () => {
    expect(completeMode(80, 2, 0)).toBe('blocked');
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run:

```bash
npm test -- apps/web/test/completion.test.ts
```

Expected: FAIL。`completeMode` 未导出或不是函数。

- [ ] **Step 3: 实现 completeMode**

在 `apps/web/src/app/completion.ts` 追加：

```ts
export type CompleteMode = 'direct' | 'confirm-fill' | 'blocked';

/**
 * 今日卡片的完成入口：
 * - 进度满：直接完成；
 * - 进度未满且没有子任务：先确认，再把进度补到 100；
 * - 有子任务但没全勾完，或者有子任务但进度还没同步：不给完成，
 *   因为 setProgress 不接受有子任务的任务。
 */
export function completeMode(
  progress: number,
  subtaskCount: number,
  unfinishedSubtaskCount: number,
): CompleteMode {
  if (unfinishedSubtaskCount > 0) {
    return 'blocked';
  }
  if (progress >= 100) {
    return 'direct';
  }
  if (subtaskCount > 0) {
    return 'blocked';
  }
  return 'confirm-fill';
}
```

- [ ] **Step 4: 跑测试，确认通过**

Run:

```bash
npm test -- apps/web/test/completion.test.ts
```

Expected: PASS，8 个用例通过（2 个 canUndo + 6 个 completeMode）。

- [ ] **Step 5: 改 TodayCard**

在 `apps/web/src/components/TodayCard.tsx` 顶部补 import：

```ts
import { completeMode } from '../app/completion';
```

在 `TodayCardProps` 里加 prop：

```ts
onRequestComplete: (progress: number) => void;
```

在解构参数里加：

```ts
onRequestComplete,
```

在进度状态与 effects 之后加。`done` 和 `archived` 都算子任务已勾完，其余算未勾：

```ts
const unfinishedSubtasks = subtasks.filter(
  (subtask) => subtask.status !== 'done' && subtask.status !== 'archived',
).length;
const mode = completeMode(progress, subtasks.length, unfinishedSubtasks);
const blockedTitle =
  unfinishedSubtasks > 0 ? '先勾完子任务' : '子任务进度还没同步，刷新后再试';
```

在 `finish` 后面加：

```ts
/** 进度未满：先把手上的进度落库，再交给页面弹确认。 */
function requestComplete(): void {
  if (closing) {
    return;
  }
  flushProgress();
  onRequestComplete(progressRef.current);
}
```

把弹性任务的「完成」按钮改成：

```tsx
<button
  type="button"
  className="btn btn-primary"
  disabled={closing || mode === 'blocked'}
  title={mode === 'blocked' ? blockedTitle : undefined}
  onClick={mode === 'confirm-fill' ? requestComplete : finish}
>
  完成
</button>
```

保留固定项分支的「打卡」按钮不变；它仍直接调用 `finish`。

- [ ] **Step 6: 改 TodayPage**

在 `apps/web/src/pages/TodayPage.tsx` 的 state 区加：

```ts
const [confirmComplete, setConfirmComplete] = useState<{
  item: TodayItem;
  progress: number;
} | null>(null);
```

在 `checkIn` 后加两个处理函数：

```ts
const requestComplete = (item: TodayItem, progress: number): void => {
  if (progress >= 100) {
    checkIn(item);
    return;
  }
  setConfirmComplete({ item, progress });
};

const confirmCompleteNow = (): void => {
  const target = confirmComplete;
  setConfirmComplete(null);
  if (target === null) {
    return;
  }
  void run(async () => {
    await container.taskPool.setProgress(target.item.task.id, 100);
    await container.today.completeEntry(date, target.item.entry.id);
    showDoneNotice(target.item, false);
  });
};
```

给 `TodayCard` 传新 prop：

```tsx
onComplete={() => checkIn(item)}
onRequestComplete={(progress) => requestComplete(item, progress)}
```

在现有 `ConfirmDialog` 附近加确认框：

```tsx
<ConfirmDialog
  open={confirmComplete !== null}
  title="进度还没满"
  message={
    confirmComplete === null
      ? ''
      : `「${confirmComplete.item.task.title}」当前进度 ${confirmComplete.progress}%。确定完成吗？完成后进度记为 100%。`
  }
  confirmLabel="确定完成"
  onCancel={() => setConfirmComplete(null)}
  onConfirm={confirmCompleteNow}
/>
```

- [ ] **Step 7: 跑测试和类型检查**

Run:

```bash
npm test -- apps/web/test/completion.test.ts
npm run typecheck -w @elastic-reminder/web
```

Expected: 8 个用例通过；TypeScript 无错误。

- [ ] **Step 8: 浏览器里验一遍**

Run:

```bash
npm run dev
```

Expected: domain 先 build；server 在 `8787`，web 在 `5173`。打开 `http://localhost:5173`。

按下面顺序操作：

1. 新建一条没有子任务的弹性任务，进入「今日」，确保它出现在清单里。进度为 0% 时点「完成」。
   - 预期：出现「进度还没满」确认框，显示当前 0%。点「取消」，卡片还在，进度不变。
2. 再点「完成」，点「确定完成」。
   - 预期：卡片消失；任务库「已归档」里这条进度 100，显示完成日期；今日「今日完成」数 +1；提示是「已完成」，没有「撤销」。
3. 新建一条带两个子任务的弹性任务，抽进今日，只勾一个子任务。
   - 预期：「完成」按钮置灰，悬停提示「先勾完子任务」。勾完第二个后按钮可用，点完成不弹确认框，直接归档。
4. 新建一条固定项（每天），刷新今日，点「打卡」。
   - 预期：提示「已打卡」，有「撤销」；点撤销后回到今日清单。
5. 新建一条弹性任务，抽进今日，点十次「+10」到 100%，点「完成」。
   - 预期：不弹确认框，直接归档。

- [ ] **Step 9: 提交**

```bash
git add apps/web/src/app/completion.ts apps/web/test/completion.test.ts apps/web/src/components/TodayCard.tsx apps/web/src/pages/TodayPage.tsx
git commit -m "feat(web): 今日完成进度未满时先确认再补满"
```

---

### Task 3: 文档与全量回归

**Files:**
- Modify: `README.md`（「当前进度」段）
- Modify: `docs/prd-fr-map.md:37`（FR-24 行）
- Modify: `README.md`（测试数量，若实际数变了）

**Interfaces:**
- Consumes: Task 1 / Task 2 的行为
- Produces: 无代码接口

- [ ] **Step 1: 更新 README**

在「当前进度」的 P0 段后面加一条：

```markdown
- **今日完成确认**：进度没满时点「完成」先弹确认；确认后进度记 100 再归档。弹性任务完成后只显示「已完成」，撤销只留给固定项打卡。
```

- [ ] **Step 2: 更新 FR 映射**

把 `docs/prd-fr-map.md` 的 FR-24 行状态改成：

```markdown
| FR-24 | P0 | `todayService.completeEntry`、`rules/status.ts`、`taskPoolService.archiveTask / restoreTask` | 已实现（归档可在任务库查看并放回库里，进度归零；今日页进度未满时确认后补满 100 再完成；弹性任务完成后不给撤销） |
```

- [ ] **Step 3: 跑全量测试**

Run:

```bash
npm test
```

Expected: 全部通过。记录输出里的测试总数；README 当前写的是「共 659 项」，把它改成实际值（本次预期 667 项）。

- [ ] **Step 4: 跑全量类型检查**

Run:

```bash
npm run typecheck
```

Expected: 所有 workspace 构建与类型检查通过。

- [ ] **Step 5: 提交**

```bash
git add README.md docs/prd-fr-map.md
git commit -m "docs: 记录今日完成确认与撤销口径"
```

---

## 验收对照

| 需求 | 落点 | 验证 |
| --- | --- | --- |
| 弹性任务完成后不再显示撤销 | Task 1：`canUndoCompletion`、`TodayPage` 提示 | 单测 + 浏览器第 2 步 |
| 进度未满先确认，确认后补满 100 | Task 2：`completeMode`、`TodayCard`、`TodayPage` | 单测 + 浏览器第 1、2、5 步 |
| 有子任务时保持门槛 | Task 2：`completeMode` 的 `blocked` 分支 | 单测 + 浏览器第 3 步 |
| 固定项撤销不变 | Task 1：`canUndoCompletion('routine')` | 单测 + 浏览器第 4 步 |
| 不产生新依赖、不改状态机 | Global Constraints | `git diff` 审阅 |
