# CI 测试确定性修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 让 `npm test` 不依赖宿主时区、运行时刻和 Docker 环境，修掉 CI 的 22 个失败和本地 17:00 后的 6 个失败。

**Architecture:** 测试入口统一固定 `TZ=Asia/Shanghai` 和 `DOCKER_SOCKET=/nonexistent`；3 个使用真实时钟的测试文件用 Vitest 假 Date 固定到同一个工作日上午。生产代码不动。

**Tech Stack:** Vitest 5、Node 22、npm scripts；无新依赖。

**Spec:** `docs/superpowers/specs/2026-12-17-ci-test-determinism.md`

## Global Constraints

- 只改测试入口与测试文件；不改 `apps/server/src`、`packages/domain/src`。
- `TZ` 固定为 `Asia/Shanghai`，与 Docker 运行时一致。
- 假 Date 固定在 `2026-12-17T10:30:00+08:00`，只 fake `Date`，不 fake 定时器。
- 不新增依赖，不改 CI workflow。
- 验收必须在 22:00 CST 和 `TZ=UTC` 两种环境下跑全量。

---

### Task 1: 固定测试进程的时区与 Docker socket

**Files:**
- Modify: `package.json`（root `test` script）

- [ ] **Step 1: 改 test 脚本**

```json
"test": "npm run build -w @elastic-reminder/domain && TZ=Asia/Shanghai DOCKER_SOCKET=/nonexistent vitest run"
```

- [ ] **Step 2: 跑时区组**

```bash
npm test -- apps/server/test/ackScheduler.test.ts apps/server/test/taskStartScheduler.test.ts apps/server/test/busyScheduler.test.ts apps/server/test/ai.test.ts packages/domain/test/drawService.test.ts packages/domain/test/schedulingWindow.test.ts
```

Expected: `89 passed | 1 skipped`。

- [ ] **Step 3: 跑 Docker 组**

```bash
npm test -- apps/server/test/admin.test.ts apps/server/test/chatCoverage.test.ts
```

Expected: 全过；`admin` 10 个、`chatCoverage` 18 个。

- [ ] **Step 4: 提交**

```bash
git add package.json
git commit -m "test: 固定测试时区与 docker socket"
```

---

### Task 2: 固定 3 个真实时钟测试的日期

**Files:**
- Create: `apps/server/test/fixedTime.ts`
- Modify: `apps/server/test/chatActions.test.ts`
- Modify: `apps/server/test/chatCoverage.test.ts`
- Modify: `apps/server/test/pageToday.test.ts`

- [ ] **Step 1: 写固定时间 helper**

```ts
import { vi } from 'vitest';

/** 测试统一停在工作日上午，避开 17:00 后窗口收窄和宿主时区差异。 */
export const TEST_NOW = new Date('2026-12-17T10:30:00+08:00');
export const TEST_DATE = '2026-12-17';

export function useFixedDate(): void {
  vi.useFakeTimers({ now: TEST_NOW, toFake: ['Date'] });
}
```

- [ ] **Step 2: 改 chatActions 测试**

`beforeEach` 里先 `useFixedDate()` 再建容器；加 `afterEach(() => vi.useRealTimers())`；`TODAY` 改成 `TEST_DATE`，删掉不再使用的 `localDate`。

- [ ] **Step 3: 改 chatCoverage 测试**

同样在 `beforeEach` 里先 `useFixedDate()`；加 `afterEach(() => vi.useRealTimers())`。

- [ ] **Step 4: 改 pageToday 测试**

`beforeAll` 先 `useFixedDate()` 再 `createApp`；`afterAll` 关闭 server 后 `vi.useRealTimers()`；`today` 改成 `TEST_DATE`，删掉 `localDateOf`。

- [ ] **Step 5: 跑 3 个文件**

```bash
npm test -- apps/server/test/chatActions.test.ts apps/server/test/chatCoverage.test.ts apps/server/test/pageToday.test.ts
```

Expected: `29 passed`。

- [ ] **Step 6: 提交**

```bash
git add apps/server/test/fixedTime.ts apps/server/test/chatActions.test.ts apps/server/test/chatCoverage.test.ts apps/server/test/pageToday.test.ts
git commit -m "test: 固定今日流程用例的日期"
```

---

### Task 3: 全量验收与文档

**Files:**
- Modify: `README.md`（测试条目补一句）

- [ ] **Step 1: 全量测试（22:00 CST）**

```bash
npm test
```

Expected: `83 files passed; 667 passed | 1 skipped`。

- [ ] **Step 2: 敌对时区**

```bash
TZ=UTC npm test
```

Expected: 仍 `667 passed | 1 skipped`（脚本覆盖 TZ）。

- [ ] **Step 3: 类型检查**

```bash
npm run typecheck
```

Expected: exit 0。

- [ ] **Step 4: README**

在测试条目末尾补：「测试入口固定 `TZ=Asia/Shanghai` 与假日期，不依赖宿主时区或运行时刻。」

- [ ] **Step 5: 提交**

```bash
git add README.md
git commit -m "docs: 说明测试的固定时区与日期"
```

---

## 验收对照

| 需求 | 落点 | 验证 |
| --- | --- | --- |
| 18 个时区失败 | Task 1 `TZ=Asia/Shanghai` | 时区组 89 通过 |
| 4 个 Docker 失败 | Task 1 `DOCKER_SOCKET=/nonexistent` | admin 10 + chatCoverage 18 通过 |
| 6 个墙钟失败 | Task 2 假 Date | 3 个文件 29 通过；22:00 全量通过 |
| 不依赖宿主 | Task 1 + 2 | `TZ=UTC npm test` 通过 |
| 生产代码不动 | Global Constraints | `git diff apps/server/src packages/domain/src` 为空 |
