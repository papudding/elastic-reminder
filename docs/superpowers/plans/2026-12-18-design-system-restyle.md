# 弹性任务清单 · 纸感清单精炼版 改造计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `docs/redesign` 里的五屏设计稿与八张状态稿落到 `apps/web`，不改功能、不改数据层。

**Architecture:** 先立令牌与控件层（`global.css` 的 `:root` 与新基础类），再按页替换结构；跨页共用的东西只有三个新单元——`ToastProvider`（底部反馈）、`useToast`（调用入口）、`ErrorPanel`（可重试的失败面板）。页面改动以 CSS 为主，只有今日、任务库、统计、日程需要动 JSX 结构；逻辑性的东西（日期标签、进度反馈文案、抽取阶段、柱高）抽成纯函数放 `apps/web/src/app/`，用 node 环境的 vitest 测。

**Tech Stack:** React 19 + Vite 8 + TypeScript 7；样式单文件 `apps/web/src/styles/global.css`；测试 vitest 5（node 环境，无 DOM 测试库）。

**Spec:** `docs/redesign/README.md`（设计口径与状态说明），视觉基准 `docs/redesign/*.png`。

## Global Constraints

- Node ≥ 22.5，npm workspaces；不要新增运行时依赖，也不要引入 jsdom / testing-library / CSS-in-JS。
- 样式全部写在 `apps/web/src/styles/global.css`，不新建 CSS 文件、不加内联大段样式。
- 颜色、圆角、字号只从 `:root` 令牌取；页面里不出现新的裸色值（`color-mix` 可以用令牌算）。
- 卡片统一 1px 发丝线、无投影；状态靠浅色块区分。
- 触控高度：次级控件 ≥ 30px，主要控件 ≥ 34px；底部 Tab 项 62px 胶囊内。
- 文案：已有功能文案不改；新增文案按本文任务里给的原文，一个字都不要顺手改。
- `prefers-color-scheme: dark` 与 `max-width: 480px` 两段必须同步；每个改动都要在两处复核。
- 每个任务收尾跑：`npm test` 与 `npm run typecheck`（首次约 40s，因为 typecheck 会先 build 各 workspace）。
- 提交信息用 `style(web):` / `feat(web):` 前缀，一个任务一个提交。

## 执行前置（新会话先读这节）

这份计划假设执行者没有本仓库的会话上下文。下面七件事不做，后面每一步都会卡。

### 0.1 分支与基线

- 从 `62ef3d2`（设计文档提交）切分支：`git checkout -b feat/paper-design`。
- 认基线：`npm test` 应为 **89 个文件 / 719 通过 / 1 跳过**（本机实测 3.3s，加 domain build 约 15s）。数量对不上先停下来问，不要在本分支顺手修别人的红。
- 每个 Phase 收口加一次 `npm run build -w @elastic-reminder/web`：tsc 查不出 CSS 与 `import.meta` 的构建期问题。

### 0.2 数据目录必须落在工程内

沙箱是 workspace-write，服务端默认数据目录是 `~/.elastic-reminder`（工程外），**起不来**。实测报错：

```
ERR_SQLITE_ERROR: attempt to write a readonly database
```

统一改用工程内目录，所有 dev 命令都带前缀：

```bash
ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev
```

并把它写进 `.gitignore`（现有规则只盖了 `*.db`，数据目录里还有 `ack-secret`、`review-runs.json`）：

```
# 本地开发数据目录
.data/
```

端口：server `127.0.0.1:8787`，web `5173`（`/api` 代理到 8787）。自检：

```bash
curl -s http://127.0.0.1:8787/api/health
```

Expected: `{"status":"ok","service":"elastic-reminder-server"}`。

### 0.3 造数据：空库验不了任何卡片

仓库没有 seed 脚本，新库的今日页永远是空态。每次要验卡片前，先造出「3 条在库 + 至少 2 条今日 + 1 个固定项」：

1. 开 `http://localhost:5173`，任务库点「记一条」，加三条：
   - `整理浏览器导入的任务`，预估 15 分钟，标签 `工作`
   - `回邮件`，预估 40 分钟，标签 `工作`
   - `读《深度工作》第 4 章`，预估 30 分钟，标签 `个人`
2. 前两条点「放进今日」；固定项页加 `每天喝水`，固定时间 `09:00`。
3. 回今日页：应有 1 条固定项 + 2 张任务卡。

要清空重来：停服务 → `rm -rf .data` → 重启。

### 0.4 定位约定：行号会漂

本文的 `file:line` 是 `62ef3d2` 的快照；Task 2 改完 CSS，后面的行号全作废。**以锚点为准**：

- CSS 用选择器与注释锚点：`/* ---------- 卡片 ---------- */`、`.app-tabs {`、`.card {`。
- TSX 用文案或 JSX 形状锚点：`<div className="page-head">`、`className="card-actions"`、`{weeks.map(`。
- 找不到就 `grep -n "<锚点>" <file>`，不要硬按行号改。

### 0.5 设计图的读法

`docs/redesign/*.png` 是 2 倍图（780 × 1688）。**动手前先用读图工具看一遍**，按 390 宽换算：

| 任务 | 必读 |
| --- | --- |
| Task 5 / 6 / 7 / 8 / 9 | `01-today.png` |
| Task 11 | `03-pool.png` |
| Task 12 | `04-routines.png` |
| Task 13 | `05-stats.png` |
| Task 14 | `02-schedule.png` |
| Task 16 | 全部 + `states-*.png` |
| Task 17 | `contact-sheet.png` |

字号从 2 倍图量出来除以 2，别拿图上像素当 CSS 值。

### 0.6 执行顺序：串行

17 个任务全部改同一个 `global.css`，并行必冲突。规则：

- 严格按 Task 0 → 17 顺序；Subagent 驱动时一个任务一个 subagent，**同一 Phase 内也不并行**。
- 每个 Phase 收口由 lead 跑 `npm test`、`npm run typecheck`、`npm run build -w @elastic-reminder/web`，并手检本 Phase 覆盖的屏。

### 0.7 工具与权限

- 截图：ego-browser，视口 390×844、DPR 2，存 PNG。
- 图片处理：先 `load_workspace_dependencies` 拿 Python 路径，不要硬编码 `/Users/papudding/.dsh/...`。
- Ardot（Task 17）：先 `FetchFileInfo` 确认 `759320568519065` 可读，再 `Search` 确认组件 id 没变；MCP 未授权就先授权，别硬跑。

## 与设计稿的偏离（先看这节，别以为是漏做）

1. **保留 6 个 Tab**（今日 / 任务库 / 日程 / 固定项 / 统计 / 设置），设计稿的 5 Tab 不落地——用户已确认。
2. **固定项页的「本周打卡」7 个圆点不做**：现有数据只有周聚合（`weeklyCompletion`）与隐藏次数（`skipCounts`），没有按天的打卡序列，硬做要加查询。等确认了再做。
3. **头部右上是「AI」不是「说一句」**：它打开的是 `ChatSheet`（文字 + 语音），叫 AI 更准确；改文案是独立决定。
4. **今日卡的「更多」是展开行，不是浮层菜单**：点卡头右侧 `…` 展开第二排次级操作，避免为一个菜单引入弹层与焦点管理。
5. **今日页保留「列表 / 时间线」切换**：设计稿省掉了，但时间线是已上线能力，不能因为改版删掉。
6. **抽取等待卡的「改用规则」不做**：`container.draw.draw(date)` 不接受引擎覆盖参数，前端没法强制走规则；AI 失败本来就会自动降级。本期只留「取消」。
7. **下拉换一条不做「松手换成哪条」预告**：页面拿不到下一条候选（换哪条由 `drawSpecific` 决定），硬预告会骗人。保留阈值提示文案与卡片抬升态，不显示「0.82 / 1.00」这种工程指标。

---

## 文件结构

**新建**

| 路径 | 职责 |
| --- | --- |
| `apps/web/src/app/toastQueue.ts` | toast 队列的纯状态迁移（push / dismiss），可测 |
| `apps/web/src/app/ToastContext.tsx` | `ToastProvider` + `useToast()`，3 秒自动收 |
| `apps/web/src/components/Toast.tsx` | 底部深色胶囊，文本 + 可选撤销 |
| `apps/web/src/components/ErrorPanel.tsx` | 失败面板：图标 + 文案 + 重试 |
| `apps/web/src/components/TabIcons.tsx` | 6 个 Tab 的行内 SVG（currentColor） |
| `apps/web/src/components/TodaySkeleton.tsx` | 今日首屏骨架 |
| `apps/web/src/components/DrawingCard.tsx` | 抽取等待卡（步骤 + 进度 + 取消） |
| `apps/web/src/components/DateStrip.tsx` | 日程页 7 天日期条 |
| `apps/web/src/app/dateLabel.ts` | `chineseDateLabel` / `isoWeekNumber` |
| `apps/web/src/app/progressFeedback.ts` | `clampProgress` / `progressToast` / `saveFailureMessage` |
| `apps/web/src/app/drawPhase.ts` | `drawPhase(elapsedMs)` |
| `apps/web/src/app/barGeometry.ts` | `barHeight` |
| `apps/web/test/designTokens.test.ts` | CSS 令牌与基础类的契约测试 |
| `apps/web/test/toastQueue.test.ts` | toast 队列测试 |
| `apps/web/test/dateLabel.test.ts` | 日期标签测试 |
| `apps/web/test/progressFeedback.test.ts` | 进度反馈文案测试 |
| `apps/web/test/drawPhase.test.ts` | 抽取阶段测试 |
| `apps/web/test/barGeometry.test.ts` | 柱高测试 |

**修改**

`.gitignore`（Task 0）、`apps/web/src/styles/global.css`（主战场）、`apps/web/src/App.tsx`（挂 Provider）、`apps/web/src/components/AppShell.tsx`（Tab 栏）、`apps/web/src/components/TodayCard.tsx`、`apps/web/src/components/PoolTaskCard.tsx`、`apps/web/src/components/ConfirmDialog.tsx`、`apps/web/src/pages/TodayPage.tsx`、`PoolPage.tsx`、`SchedulePage.tsx`、`RoutinesPage.tsx`、`StatsPage.tsx`、`docs/redesign/README.md`（Task 17 改 Tab 口径）。

**删除**

`apps/web/src/components/ProgressRing.tsx`（Task 11 之后无引用）。

---

## Phase A · 地基

### Task 0: 准备分支、数据目录与基线

**Files:**
- Modify: `.gitignore`
- Test: 无

**Interfaces:**
- Produces: 一个能跑起来、有数据、测试基线清楚的开发环境；后续所有任务的 dev 命令都依赖 `.data/` 这个约定。

- [ ] **Step 1: 切分支并记基线**

```bash
git checkout -b feat/paper-design
npm test
```

Expected: `Test Files 89 passed (89)`、`Tests 719 passed | 1 skipped (720)`。把这两个数记下来，后面每轮对比。

- [ ] **Step 2: 忽略本地数据目录**

`.gitignore` 的 `# 本地数据库` 段之前追加：

```
# 本地开发数据目录
.data/
```

- [ ] **Step 3: 起服务并自检**

```bash
ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev
```

（放后台作业或另开终端；它会同时起 domain 监听、server 8787、web 5173。）

Expected: 日志里 `数据库：<repo>/.data/elastic-reminder.db`；另一个终端 `curl -s http://127.0.0.1:8787/api/health` 返回 `{"status":"ok",...}`。

- [ ] **Step 4: 造数据**

按「执行前置 0.3」走一遍：3 条任务、2 条放进今日、1 个 `每天喝水` 固定项。

Expected: 今日页看到固定项卡 + 两张任务卡；任务库显示在库 3 条。

- [ ] **Step 5: 提交**

```bash
git add .gitignore
git commit -m "chore: 忽略本地开发数据目录"
```

### Task 1: 设计令牌与契约测试

**Files:**
- Modify: `apps/web/src/styles/global.css:1-40`（`:root` 块）, `apps/web/src/styles/global.css:1546-1560`（夜间块）
- Test: `apps/web/test/designTokens.test.ts`

**Interfaces:**
- Produces: CSS 变量 `--radius-card`、`--radius-pill`、`--ok-soft`、`--danger-soft`、`--type-title`、`--type-subtitle`、`--type-card-title`、`--type-body`、`--type-meta`、`--type-label`，后续所有任务只能用这些名字。

- [ ] **Step 1: 写契约测试**

```ts
// apps/web/test/designTokens.test.ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../apps/web/src/styles/global.css', import.meta.url), 'utf8');

function blockOf(selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`missing selector ${selector}`);
  const end = css.indexOf('}', start);
  return css.slice(start, end);
}

describe('设计令牌', () => {
  const root = blockOf(':root {');

  it.each([
    ['--paper', '#f7f2e8'],
    ['--surface', '#fffdf7'],
    ['--ink', '#1f1b15'],
    ['--ink-2', '#4a4339'],
    ['--muted', '#8b8172'],
    ['--line', '#e6ddcb'],
    ['--line-strong', '#d5c9b3'],
    ['--accent', '#a34a24'],
    ['--accent-soft', '#f0ddcd'],
    ['--ok', '#4d6647'],
    ['--danger', '#9c2f20'],
    ['--radius-card', '10px'],
    ['--radius-pill', '32px'],
    ['--ok-soft', '#dfe6d8'],
    ['--danger-soft', '#f3ded9'],
    ['--type-title', '34px'],
    ['--type-subtitle', '20px'],
    ['--type-card-title', '17px'],
    ['--type-body', '12px'],
    ['--type-meta', '11px'],
    ['--type-label', '10px'],
  ])('%s = %s', (name, value) => {
    expect(root).toContain(`${name}: ${value};`);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run apps/web/test/designTokens.test.ts`
Expected: FAIL，`--radius-card` 等新令牌缺失（旧令牌那几条已通过）。

- [ ] **Step 3: 加令牌**

在 `:root` 的 `--shadow: ...;` 之后追加：

```css
  /* 重设计：纸感清单·精炼版 */
  --radius-card: 10px;
  --radius-pill: 32px;
  --ok-soft: #dfe6d8;
  --danger-soft: #f3ded9;
  --type-title: 34px;
  --type-subtitle: 20px;
  --type-card-title: 17px;
  --type-body: 12px;
  --type-meta: 11px;
  --type-label: 10px;
```

夜间块（`@media (prefers-color-scheme: dark) { :root {` 内）补两行：

```css
    --ok-soft: #2f3a2b;
    --danger-soft: #3b2620;
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run apps/web/test/designTokens.test.ts`
Expected: PASS（21 条全绿）。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/styles/global.css apps/web/test/designTokens.test.ts
git commit -m "style(web): 加纸感清单精炼版设计令牌"
```

---

### Task 2: 基础控件层

**Files:**
- Modify: `apps/web/src/styles/global.css`（`卡片` 段 528-548、`按钮` 段 345-410、`筛选片` 段 413-455、`今日页折叠的日程设置` 前的 `section-title`）
- Test: `apps/web/test/designTokens.test.ts`（追加断言）

**Interfaces:**
- Produces: `.card`（无投影、`--radius-card`）、`.btn` / `.btn-primary`（柿色）、`.chip` / `.chip-on`、`.tag`、`.section-title`、`.progress-line` + `.progress-line-track` / `.progress-line-fill` / `.progress-line-label` / `.progress-line-value`。

- [ ] **Step 1: 追加契约断言（先失败）**

在 `designTokens.test.ts` 的 `describe` 末尾加：

```ts
  it('卡片无投影且圆角取自令牌', () => {
    const card = blockOf('.card {');
    expect(card).toContain('border: 1px solid var(--line);');
    expect(card).toContain('border-radius: var(--radius-card);');
    expect(card).toContain('box-shadow: none;');
  });

  it('主按钮用柿色', () => {
    const primary = blockOf('.btn-primary {');
    expect(primary).toContain('background: var(--accent);');
  });

  it('进度条是三像素发丝条', () => {
    const track = blockOf('.progress-line-track {');
    expect(track).toContain('height: 3px;');
  });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run apps/web/test/designTokens.test.ts`
Expected: FAIL —— `.card` 仍带 `box-shadow: var(--shadow)`，`.btn-primary` 仍用 `var(--ink)`，`.progress-line-track` 不存在。

- [ ] **Step 3: 改基础类**

替换 `.card` 整段：

```css
.card {
  position: relative;
  margin: 12px 0;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: none;
  transition: transform 0.18s ease;
}
```

替换 `.btn` 与 `.btn-primary` 的底色/尺寸（保留 hover/active/disabled 规则，只改这一层的值）：

```css
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 7px 12px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: transparent;
  color: var(--ink-2);
  font-size: var(--type-body);
  letter-spacing: 0;
  white-space: nowrap;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
}

.btn-primary {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--paper);
}

.btn-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 88%, var(--ink));
  border-color: color-mix(in srgb, var(--accent) 88%, var(--ink));
  color: var(--paper);
}
```

`.chip` 改高度与圆角，并在其后追加 `.tag` / `.section-title` / `.progress-line`：

```css
.chip {
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid var(--line-strong);
  border-radius: 15px;
  background: transparent;
  color: var(--ink-2);
  font-size: 12px;
  cursor: pointer;
}

.tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 4px;
  background: var(--paper-deep);
  color: var(--ink-2);
  font-size: var(--type-label);
  line-height: 1.3;
}

.section-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin: 18px 0 6px;
  color: var(--muted);
  font-family: var(--font-sans);
  font-size: var(--type-meta);
  font-weight: 500;
  letter-spacing: 1.4px;
}

.progress-line {
  display: grid;
  grid-template-columns: 1fr auto;
  row-gap: 6px;
  margin: 10px 0 2px;
}

.progress-line-label,
.progress-line-value {
  color: var(--muted);
  font-size: var(--type-label);
  font-variant-numeric: tabular-nums;
}

.progress-line-value {
  color: var(--accent);
}

.progress-line-track {
  grid-column: 1 / -1;
  height: 3px;
  border-radius: 2px;
  background: var(--line-strong);
  overflow: hidden;
}

.progress-line-fill {
  display: block;
  height: 3px;
  border-radius: 2px;
  background: var(--accent);
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run apps/web/test/designTokens.test.ts`
Expected: PASS（24 条）。

- [ ] **Step 5: 手检不回归**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`（另开终端），浏览器开 `http://localhost:5173`，视口 390×844。
Expected: 卡片是发丝线无阴影；主按钮变柿色；设置页、运维面板的按钮只变尺寸与颜色，布局不错位。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/styles/global.css apps/web/test/designTokens.test.ts
git commit -m "style(web): 卡片按钮标签改成发丝线与柿色主操作"
```

---

### Task 3: Toast 基建

**Files:**
- Create: `apps/web/src/app/toastQueue.ts`, `apps/web/src/app/ToastContext.tsx`, `apps/web/src/components/Toast.tsx`
- Modify: `apps/web/src/App.tsx:44-61`, `apps/web/src/styles/global.css`（文件末尾追加 `toast` 段）
- Test: `apps/web/test/toastQueue.test.ts`

**Interfaces:**
- Produces:
  - `interface ToastInput { text: string; actionLabel?: string; onAction?: () => void }`
  - `pushToast(state: ToastState, input: ToastInput, id: number): ToastState`
  - `dismissToast(state: ToastState, id: number): ToastState`
  - `useToast(): { show(input: ToastInput): void }`
- Consumes: Task 1 的 `--ink` / `--paper` / `--accent-soft` / `--radius-pill`。

- [ ] **Step 1: 写队列测试**

```ts
// apps/web/test/toastQueue.test.ts
import { describe, expect, it } from 'vitest';
import { dismissToast, emptyToastState, pushToast } from '../src/app/toastQueue';

describe('toast 队列', () => {
  it('放进来一条并带 id', () => {
    const next = pushToast(emptyToastState, { text: '已 +10', actionLabel: '撤销' }, 7);
    expect(next.current).toMatchObject({ id: 7, text: '已 +10', actionLabel: '撤销' });
  });

  it('同一时刻只保留最新一条', () => {
    const first = pushToast(emptyToastState, { text: '已 +10' }, 1);
    const second = pushToast(first, { text: '已 −10' }, 2);
    expect(second.current?.text).toBe('已 −10');
  });

  it('撤销回调跟着一起搬过去', () => {
    let called = 0;
    const next = pushToast(emptyToastState, { text: '已 +10', onAction: () => { called += 1; } }, 3);
    next.current?.onAction?.();
    expect(called).toBe(1);
  });

  it('id 对不上时不清当前 toast', () => {
    const shown = pushToast(emptyToastState, { text: '已 +10' }, 4);
    expect(dismissToast(shown, 5)).toBe(shown);
    expect(dismissToast(shown, 4).current).toBeNull();
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run apps/web/test/toastQueue.test.ts`
Expected: FAIL，`Cannot find module '../src/app/toastQueue'`。

- [ ] **Step 3: 写队列与 Provider**

```ts
// apps/web/src/app/toastQueue.ts
export interface ToastInput {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastMessage extends ToastInput {
  id: number;
}

export interface ToastState {
  current: ToastMessage | null;
}

export const emptyToastState: ToastState = { current: null };

/** 同一时刻只显示一条：新消息直接顶掉旧的。 */
export function pushToast(state: ToastState, input: ToastInput, id: number): ToastState {
  return { current: { ...input, id } };
}

export function dismissToast(state: ToastState, id: number): ToastState {
  return state.current !== null && state.current.id === id ? emptyToastState : state;
}
```

```tsx
// apps/web/src/app/ToastContext.tsx
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Toast } from '../components/Toast';
import { dismissToast, emptyToastState, pushToast, type ToastInput } from './toastQueue';

const TOAST_MS = 3000;

const ToastContext = createContext<{ show: (input: ToastInput) => void }>({ show: () => undefined });

export function useToast(): { show: (input: ToastInput) => void } {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(emptyToastState);
  const idRef = useRef(0);
  const timer = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const show = useCallback((input: ToastInput) => {
    idRef.current += 1;
    const id = idRef.current;
    setState((current) => pushToast(current, input, id));
    clearTimer();
    timer.current = window.setTimeout(() => setState((current) => dismissToast(current, id)), TOAST_MS);
  }, [clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <Toast message={state.current} />
    </ToastContext.Provider>
  );
}
```

```tsx
// apps/web/src/components/Toast.tsx
import type { ToastMessage } from '../app/toastQueue';

export function Toast({ message }: { message: ToastMessage | null }) {
  if (message === null) {
    return null;
  }

  return (
    <div className="toast" role="status" aria-live="polite">
      <span className="toast-text">{message.text}</span>
      {message.actionLabel !== undefined && message.onAction !== undefined && (
        <>
          <span className="toast-divider" aria-hidden="true" />
          <button type="button" className="toast-action" onClick={message.onAction}>
            {message.actionLabel}
          </button>
        </>
      )}
    </div>
  );
}
```

`App.tsx` 把 `ToastProvider` 挂在 `RefreshProvider` 里侧、`AppShell` 外侧：

```tsx
      <RefreshProvider>
        <ToastProvider>
          <AppShell activeTab={tab} onSelect={select}>
            {/* 原样保留 */}
          </AppShell>
        </ToastProvider>
      </RefreshProvider>
```

CSS 追加到文件末尾：

```css
/* ---------- 底部反馈 ---------- */

.toast {
  position: fixed;
  left: 50%;
  bottom: calc(112px + env(safe-area-inset-bottom));
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(100% - 40px, 320px);
  padding: 10px 16px;
  border-radius: var(--radius-pill);
  background: var(--ink);
  color: var(--paper);
  font-size: 12px;
  box-shadow: 0 8px 20px -6px rgb(0 0 0 / 30%);
  transform: translateX(-50%);
  animation: toast-in 160ms ease;
}

.toast-divider {
  width: 1px;
  height: 12px;
  background: color-mix(in srgb, var(--paper) 30%, transparent);
}

.toast-action {
  border: none;
  background: none;
  color: var(--accent-soft);
  font-size: 12px;
  cursor: pointer;
}

@keyframes toast-in {
  from { opacity: 0; transform: translate(-50%, 8px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}
```

- [ ] **Step 4: 跑测试 + 类型**

Run: `npx vitest run apps/web/test/toastQueue.test.ts && npm run build -w @elastic-reminder/domain && npm run typecheck -w @elastic-reminder/web`
Expected: 4 条通过；typecheck 无错。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/app/toastQueue.ts apps/web/src/app/ToastContext.tsx apps/web/src/components/Toast.tsx apps/web/src/App.tsx apps/web/src/styles/global.css apps/web/test/toastQueue.test.ts
git commit -m "feat(web): 加底部 toast 与撤销入口"
```

---

### Task 4: 底部 Tab 栏改胶囊（6 项）

**Files:**
- Create: `apps/web/src/components/TabIcons.tsx`
- Modify: `apps/web/src/components/AppShell.tsx:54-66`, `apps/web/src/styles/global.css:1327-1362`（`底部导航` 段）
- Test: 无（纯样式与静态标记），手检代替

**Interfaces:**
- Produces: `TAB_ICONS: Record<TabKey, ReactElement>`；DOM 结构 `.app-tabs > .app-tabs-pill > .tab > (.tab-icon + .tab-label)`。

- [ ] **Step 1: 写图标表**

```tsx
// apps/web/src/components/TabIcons.tsx
import type { ReactElement } from 'react';
import type { TabKey } from './AppShell';

const paint = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function svg(children: ReactElement): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...paint}>
      {children}
    </svg>
  );
}

export const TAB_ICONS: Record<TabKey, ReactElement> = {
  today: svg(
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.8v2.2M12 19v2.2M2.8 12h2.2M19 12h2.2M5.7 5.7l1.5 1.5M16.8 16.8l1.5 1.5M18.3 5.7l-1.5 1.5M7.2 16.8l-1.5 1.5" />
    </>,
  ),
  pool: svg(
    <>
      <path d="M12 3l8 4.5-8 4.5-8-4.5L12 3z" />
      <path d="M4 12.2l8 4.5 8-4.5M4 16.6l8 4.5 8-4.5" />
    </>,
  ),
  schedule: svg(
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </>,
  ),
  routines: svg(
    <>
      <path d="M4 9.5V8a4 4 0 0 1 4-4h9" />
      <path d="M14.6 1.6L17 4l-2.4 2.4" />
      <path d="M20 14.5V16a4 4 0 0 1-4 4H7" />
      <path d="M9.4 22.4L7 20l2.4-2.4" />
    </>,
  ),
  stats: svg(<path d="M5 20V10M12 20V4.5M19 20v-7" />),
  settings: svg(
    <>
      <path d="M3.5 8.5h6M14.5 8.5h6M3.5 16h8M19.5 16h1" />
      <circle cx="12" cy="8.5" r="2.4" />
      <circle cx="16" cy="16" r="2.4" />
    </>,
  ),
  admin: svg(
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.4v2.2M12 18.4v2.2M3.4 12h2.2M18.4 12h2.2" />
    </>,
  ),
};
```

- [ ] **Step 2: 改 AppShell 标记**

```tsx
      <nav className="app-tabs" aria-label="主导航">
        <div className="app-tabs-pill">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={tab.key === activeTab ? 'tab tab-active' : 'tab'}
              aria-current={tab.key === activeTab ? 'page' : undefined}
              onClick={() => onSelect(tab.key)}
            >
              <span className="tab-icon">{TAB_ICONS[tab.key]}</span>
              <span className="tab-label">{tab.label}</span>
            </button>
          ))}
        </div>
      </nav>
```

顶部加 import：`import { TAB_ICONS } from './TabIcons';`

- [ ] **Step 3: 换底部导航样式**

整段替换 `/* ---------- 底部导航 ---------- */` 到 `/* ---------- 今日时间线 ---------- */` 之间的规则：

```css
.app-tabs {
  position: fixed;
  left: 50%;
  bottom: 0;
  z-index: 4;
  display: flex;
  width: min(100%, var(--shell));
  padding: 12px 21px calc(21px + env(safe-area-inset-bottom));
  padding-right: calc(21px + env(safe-area-inset-right));
  padding-left: calc(21px + env(safe-area-inset-left));
  background: var(--paper);
  transform: translateX(-50%);
}

.app-tabs-pill {
  display: flex;
  width: 100%;
  height: 62px;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--surface);
}

.tab {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  border: none;
  border-radius: 26px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}

.tab-icon {
  display: flex;
}

.tab-label {
  font-size: var(--type-label);
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.tab-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
  box-shadow: none;
}
```

**同时必须改外壳底部留白**：Tab 栏从 52px 变成 95px（12 + 62 + 21），原来的 66px 会让最后一屏内容被压住。`外壳` 段（`global.css:62-85`）的 `.app-shell` 改成：

```css
.app-shell {
  position: relative;
  width: 100%;
  max-width: var(--shell);
  min-height: 100dvh;
  margin: 0 auto;
  padding-bottom: calc(112px + env(safe-area-inset-bottom));
  background: var(--paper);
  box-shadow: var(--shadow);
}
```

（`DayTimeline` 这类内部滚动区不受影响，因为外层留白只是把可滚动的底边推高。）

夜间块的 `.app-tabs` 背景覆写改成 `var(--paper)`：

```css
  .app-tabs {
    background: var(--paper);
  }
```

窄屏块里若有 `.app-tabs` 的 padding 覆写，一并去掉（改为上面的 21px 基线）。

- [ ] **Step 4: 手检**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，视口 390×844 与 430×932。
Expected: 6 项等宽排在胶囊里，选中项是柿浅底 + 柿色文字与图标；标签不换行不挤压；滚到今日页最底，最后一张卡完整露在 Tab 栏上方（`.app-shell` 的 `padding-bottom` 已改 112px）。夜间模式（DevTools 模拟）下胶囊面是 `--surface`，不刺眼。

键盘也过一遍：Tab 键能依次进入六个项，回车/空格切换页签，焦点环（`outline` 柿色）在胶囊里完整显示、不被 `border-radius` + `overflow` 裁掉。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/components/TabIcons.tsx apps/web/src/components/AppShell.tsx apps/web/src/styles/global.css
git commit -m "style(web): 底部导航改六项胶囊栏"
```

---

## Phase B · 今日页

### Task 5: 日期标签与今日页标题区

**Files:**
- Create: `apps/web/src/app/dateLabel.ts`
- Modify: `apps/web/src/pages/TodayPage.tsx:498-520`（标题区）, `apps/web/src/styles/global.css`（`页面标题` 段 167-216 追加 `.page-sub`，`今日页折叠的日程设置` 段 462-528 改摘要条）
- Test: `apps/web/test/dateLabel.test.ts`

**Interfaces:**
- Produces: `isoWeekNumber(day: Date): number`、`chineseDateLabel(date: string): string`。
- Consumes: 源码里的 `date` 状态（`YYYY-MM-DD`，本地日）。

- [ ] **Step 1: 写日期测试**

```ts
// apps/web/test/dateLabel.test.ts
import { describe, expect, it } from 'vitest';
import { chineseDateLabel, isoWeekNumber } from '../src/app/dateLabel';

describe('日期标签', () => {
  it('2026-12-18 是周五第 51 周', () => {
    expect(chineseDateLabel('2026-12-18')).toBe('12月18日 周五 · 第 51 周');
  });

  it('跨年周按 ISO 归到上一年', () => {
    expect(isoWeekNumber(new Date('2026-01-01T00:00:00Z'))).toBe(1);
    expect(isoWeekNumber(new Date('2026-12-31T00:00:00Z'))).toBe(53);
    expect(isoWeekNumber(new Date('2027-01-01T00:00:00Z'))).toBe(53);
  });

  it('单数月日不补零', () => {
    expect(chineseDateLabel('2026-01-05')).toBe('1月5日 周一 · 第 2 周');
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run apps/web/test/dateLabel.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 写实现**

```ts
// apps/web/src/app/dateLabel.ts
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** ISO 8601 周序号：以 1 月 4 日所在周为第 1 周。 */
export function isoWeekNumber(day: Date): number {
  const target = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const weekday = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.floor((target.getTime() - yearStart.getTime()) / 86400000 / 7) + 1;
}

/** 12月18日 周五 · 第 51 周 */
export function chineseDateLabel(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return `${day.getUTCMonth() + 1}月${day.getUTCDate()}日 ${WEEKDAYS[day.getUTCDay()]} · 第 ${isoWeekNumber(day)} 周`;
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run apps/web/test/dateLabel.test.ts`
Expected: 3 条通过。

- [ ] **Step 5: 换标题区标记**

`TodayPage.tsx` 里把

```tsx
      <div className="page-head">
        <h2 className="page-title">今日 · {date}</h2>
        <button type="button" className="btn" onClick={() => setConfirmClose(true)}>
          今日完成
        </button>
      </div>
      <p className="page-meta">
        待办 {items.length} 条 · 今日完成 {doneToday} 条
      </p>
```

组件 `return` 之前先算时间跨度（`blocks` 不保证按时间排序）：

```tsx
  const blockSpan =
    blocks.length > 0
      ? `${blocks.map((block) => block.start).sort()[0]} — ${blocks.map((block) => block.end).sort().at(-1)}`
      : '';
```

再把那段换成：

```tsx
      <div className="page-head">
        <div className="page-head-main">
          <h2 className="page-title">今日</h2>
          <p className="page-sub">{chineseDateLabel(date)}</p>
        </div>
        <button type="button" className="btn" onClick={() => setConfirmClose(true)}>
          今日完成
        </button>
      </div>
      <p className="page-meta">
        待办 {items.length} 条 · 今日完成 {doneToday} 条 · 固定项 {fixedCount} 条
      </p>
```

`fixedCount` 在函数体顶部定义：

```tsx
  const fixedCount = items.filter((item) => item.entry.source === 'routine').length;
```

import 加：`import { chineseDateLabel } from '../app/dateLabel';`

- [ ] **Step 6: 标题与摘要条样式**

`页面标题` 段追加：

```css
.page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.page-head-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.page-sub {
  margin: 0;
  color: var(--muted);
  font-size: var(--type-body);
  font-variant-numeric: tabular-nums;
}
```

`今日页折叠的日程设置` 段里，把 `.day-context` 的 `summary` 改成一条 40px 的发丝条（保留 `<details>` 展开能力）：

```css
.day-context {
  margin: 6px 0 4px;
}

.day-context > summary {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--muted);
  font-size: var(--type-body);
  cursor: pointer;
  list-style: none;
}

.day-context > summary::-webkit-details-marker {
  display: none;
}

.day-context-action {
  margin-left: auto;
  color: var(--accent);
  font-size: var(--type-meta);
  font-weight: 500;
}
```

`TodayPage.tsx` 的 `<summary>` 里在末尾加 `<span className="day-context-action">调整</span>`。

- [ ] **Step 7: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，视口 390×844 对照 `docs/redesign/01-today.png` 的标题区。
Expected: 大标题「今日」34px 宋体，下面一行日期周序号，右上幽灵按钮；摘要条单行、右侧柿色「调整」。

```bash
git add apps/web/src/app/dateLabel.ts apps/web/test/dateLabel.test.ts apps/web/src/pages/TodayPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 今日页标题区与日期标签"
```

---

### Task 6: 今日卡进度条与主次操作

**Files:**
- Create: `apps/web/src/app/progressFeedback.ts`
- Modify: `apps/web/src/components/TodayCard.tsx:250-262`（进度环 + 下拉提示）、`apps/web/src/components/TodayCard.tsx:381-433`（操作区）
- Test: `apps/web/test/progressFeedback.test.ts`

**Interfaces:**
- Produces: `clampProgress(current: number, delta: number): number`、`progressToast(delta: number): { text: string; actionLabel: string }`、`saveFailureMessage(delta: number): string`（最后这个 Task 7 用）。
- Consumes: Task 2 的 `.progress-line*`。

- [ ] **Step 1: 写纯函数测试**

```ts
// apps/web/test/progressFeedback.test.ts
import { describe, expect, it } from 'vitest';
import { clampProgress, progressToast, saveFailureMessage } from '../src/app/progressFeedback';

describe('进度反馈', () => {
  it('夹在 0–100', () => {
    expect(clampProgress(95, 10)).toBe(100);
    expect(clampProgress(5, -10)).toBe(0);
    expect(clampProgress(40, 10)).toBe(50);
  });

  it('正负号跟 delta 走', () => {
    expect(progressToast(10)).toEqual({ text: '已 +10', actionLabel: '撤销' });
    expect(progressToast(-10)).toEqual({ text: '已 −10', actionLabel: '撤销' });
  });

  it('没存上的文案带增量', () => {
    expect(saveFailureMessage(10)).toBe('存不了：+10 只在本机这次会话里生效。');
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run apps/web/test/progressFeedback.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 写实现**

```ts
// apps/web/src/app/progressFeedback.ts
export function clampProgress(current: number, delta: number): number {
  return Math.min(100, Math.max(0, current + delta));
}

export function progressToast(delta: number): { text: string; actionLabel: string } {
  return { text: delta > 0 ? `已 +${delta}` : `已 −${Math.abs(delta)}`, actionLabel: '撤销' };
}

export function saveFailureMessage(delta: number): string {
  const sign = delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
  return `存不了：${sign} 只在本机这次会话里生效。`;
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run apps/web/test/progressFeedback.test.ts`
Expected: 3 条通过。

- [ ] **Step 5: 换卡头右下的进度环**

`TodayCard.tsx:256` 的 `{!isRoutine && <ProgressRing value={progress} />}` 删掉；`ProgressRing` import 也删。卡头 `card-head` 里保留来源徽标、时长、时段文字。

在 `<h3 className="card-title">` 之前插入进度条：

```tsx
      {!isRoutine && (
        <div className="progress-line">
          <span className="progress-line-label">今日进度</span>
          <span className="progress-line-value">{progress}%</span>
          <span className="progress-line-track">
            <span className="progress-line-fill" style={{ width: `${progress}%` }} />
          </span>
        </div>
      )}
```

- [ ] **Step 6: 操作区拆主次两排**

把 `TodayCard.tsx:381-433` 的整个 `.card-actions` 换成：

```tsx
      <div className="card-actions card-actions-primary">
        <button type="button" className="btn" onClick={openAdjust}>
          调整时段
        </button>
        {isRoutine ? (
          <button type="button" className="btn btn-primary" onClick={finish}>
            打卡
          </button>
        ) : (
          <>
            {subtasks.length === 0 && (
              <>
                <button type="button" className="btn" onClick={() => bumpProgress(-10)}>
                  −10
                </button>
                <button type="button" className="btn" onClick={() => bumpProgress(10)}>
                  +10
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={closing || mode === 'blocked'}
              title={mode === 'blocked' ? blockedTitle : undefined}
              onClick={mode === 'confirm-fill' ? requestComplete : finish}
            >
              完成
            </button>
          </>
        )}
      </div>

      {moreOpen && (
        <div className="card-actions card-actions-secondary">
          {task.url !== null && task.url !== undefined && task.url !== '' && (
            <a className="btn btn-sm" href={task.url} target="_blank" rel="noreferrer noopener">
              打开链接
            </a>
          )}
          {isRoutine ? (
            <button type="button" className="btn btn-sm" onClick={onSkip}>
              今天隐藏
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-sm" onClick={() => setAddingSubtask((current) => !current)}>
                {addingSubtask ? '收起拆分' : '拆子任务'}
              </button>
              <button type="button" className="btn btn-sm" onClick={onReplace}>
                换一条
              </button>
              <button type="button" className="btn btn-sm" onClick={onReturn}>
                放回库里
              </button>
            </>
          )}
        </div>
      )}
```

状态与卡头按钮：

```tsx
  const [moreOpen, setMoreOpen] = useState(false);
```

卡头里，`<span className="pull-hint">` 之后加：

```tsx
        <button
          type="button"
          className="card-more"
          aria-label="更多操作"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((current) => !current)}
        >
          …
        </button>
```

CSS：

```css
.card-more {
  margin-left: 8px;
  padding: 0 2px;
  border: none;
  background: none;
  color: var(--muted);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.card-actions-secondary {
  margin-top: 6px;
}

.card-actions-secondary .btn {
  min-height: 30px;
  font-size: var(--type-meta);
}
```

替换现有的 `.card-pulling` 与 `.pull-hint` 两条规则（`卡片` 段 560-580 附近），改成设计稿的抬升与柿色提示：

```css
.card-pulling {
  transition: none;
  box-shadow: 0 14px 26px -12px rgb(31 27 21 / 22%);
}

.pull-hint {
  margin-left: auto;
  opacity: 0;
  color: var(--accent);
  font-size: var(--type-label);
  letter-spacing: 0.1em;
  transition: opacity 0.12s ease;
}

.card-pulling .pull-hint {
  opacity: 1;
}
```

- [ ] **Step 7: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，视口 390×844。
Expected: 卡头右侧有 `…`；主排四个按钮（调整时段 / −10 / +10 / 完成）；点 `…` 出现第二排（拆子任务 / 换一条 / 放回库里），`aria-expanded` 跟着变；进度条 3px。

```bash
git add apps/web/src/app/progressFeedback.ts apps/web/test/progressFeedback.test.ts apps/web/src/components/TodayCard.tsx apps/web/src/styles/global.css
git commit -m "style(web): 今日卡改进度条与主次操作"
```

---

### Task 7: 保存失败与重试

**Files:**
- Modify: `apps/web/src/pages/TodayPage.tsx:770`（`onProgress` 契约）, `apps/web/src/components/TodayCard.tsx:26-47`（props 类型）、`123-159`（flush / finish）
- Test: `apps/web/test/progressFeedback.test.ts`（复用 Task 6 的 `saveFailureMessage` 断言，不新增文件）

**Interfaces:**
- Consumes: Task 6 的 `clampProgress` / `progressToast` / `saveFailureMessage`；Task 3 的 `useToast`。
- Produces: `onProgress: (value: number) => Promise<boolean>`（true = 已落库）。页面侧必须返回布尔值。

- [ ] **Step 1: 改 props 契约**

`TodayCardProps` 里：

```tsx
  /** 落库成功返回 true；失败时卡片自己转「未保存」。 */
  onProgress: (value: number) => Promise<boolean>;
```

- [ ] **Step 2: 页面侧返回真实结果**

`TodayPage.tsx:770` 换成：

```tsx
              onProgress={async (value) => {
                try {
                  await container.taskPool.setProgress(item.task.id, value);
                  return true;
                } catch {
                  return false;
                }
              }}
```

- [ ] **Step 3: 卡片内维护未保存态**

`TodayCard.tsx` 加状态与依赖：

```tsx
  const { show } = useToast();
  const [unsaved, setUnsaved] = useState<{ delta: number; previous: number } | null>(null);
```

把 `bumpProgress` 的定时回调换成一次真正带结果的写入：

```tsx
  function bumpProgress(delta: number): void {
    const previous = progressRef.current;
    const next = clampProgress(previous, delta);
    if (next === previous) {
      return;
    }
    progressRef.current = next;
    setProgress(next);
    pendingProgress.current = true;
    if (flushTimer.current !== null) {
      window.clearTimeout(flushTimer.current);
    }
    flushTimer.current = window.setTimeout(() => {
      flushTimer.current = null;
      pendingProgress.current = false;
      void persist(next, delta, previous);
    }, 260);
  }

  async function persist(next: number, delta: number, previous: number): Promise<void> {
    const ok = await onProgress(next);
    if (ok) {
      setUnsaved(null);
      if (delta !== 0) {
        const toast = progressToast(delta);
        show({
          text: toast.text,
          actionLabel: toast.actionLabel,
          onAction: () => {
            progressRef.current = previous;
            setProgress(previous);
            void onProgress(previous);
          },
        });
      }
      return;
    }
    setUnsaved({ delta, previous });
  }
```

`flushProgress` 同步改成异步（无 delta 的补写）：

```tsx
  async function flushProgress(): Promise<boolean> {
    if (!pendingProgress.current) {
      return unsaved === null;
    }
    pendingProgress.current = false;
    if (flushTimer.current !== null) {
      window.clearTimeout(flushTimer.current);
      flushTimer.current = null;
    }
    const ok = await onProgress(progressRef.current);
    if (ok) {
      setUnsaved(null);
      return true;
    }
    setUnsaved({ delta: 0, previous: unsaved?.previous ?? progressRef.current });
    return false;
  }
```

`finish` 与 `requestComplete` 要等结果：**没存上就停在卡片上**，不能让界面说完成、库里没有。

```tsx
  /** 先播完离场动画再真正提交；写入失败就留下，等用户点重试。 */
  function finish(): void {
    if (closing) {
      return;
    }
    void (async () => {
      const ok = await flushProgress();
      if (!ok) {
        return;
      }
      setClosing(true);
      window.setTimeout(onComplete, 200);
    })();
  }

  async function requestComplete(): Promise<void> {
    if (closing) {
      return;
    }
    const ok = await flushProgress();
    if (!ok) {
      return;
    }
    onRequestComplete(progressRef.current);
  }
```

`finish` 作为点击回调直接传 `finish`（已改成 async 返回 Promise，`onClick={finish}` 会悬空一个 Promise，改成 `onClick={() => void finish()}`；`requestComplete` 同理改成 `onClick={() => void requestComplete()}`）。

`submitSubtask` 里的 `flushProgress()` 改成 `await flushProgress();`（它不在异步上下文也没关系，函数本身已经是 async）。

在进度条之后、操作区之前插入提示条：

```tsx
      {unsaved !== null && (
        <div className="save-strip" role="alert">
          <span className="save-strip-text">{saveFailureMessage(unsaved.delta)}</span>
          <button
            type="button"
            className="save-strip-retry"
            onClick={() => {
              void persist(progressRef.current, unsaved.delta, unsaved.previous);
            }}
          >
            重试
          </button>
        </div>
      )}
```

import 补：`import { clampProgress, progressToast, saveFailureMessage } from '../app/progressFeedback';`、`import { useToast } from '../app/ToastContext';`

- [ ] **Step 4: 提示条样式**

```css
.save-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 0 2px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: var(--type-meta);
  line-height: 1.45;
}

.save-strip-text {
  flex: 1;
  min-width: 0;
  color: color-mix(in srgb, var(--danger) 82%, var(--ink));
}

.save-strip-retry {
  min-height: 24px;
  border: none;
  background: none;
  color: var(--danger);
  font-size: var(--type-meta);
  font-weight: 600;
  cursor: pointer;
}

.card-unsaved {
  border-color: var(--danger-soft);
}
```

卡片 `<article>` 的 className 数组里加 `unsaved !== null ? 'card-unsaved' : ''`。

- [ ] **Step 5: 手测两条路径**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`。

让一次**写**失败（别停整个服务，否则页面读不到数据就变成另一张状态了）：

1. DevTools → Network → 勾 **Offline**（或 Network conditions → Offline）。
2. 回页面点 `+10`。写入会失败，卡片应出现朱砂提示条。
3. 取消 Offline，点「重试」，提示条消失、数值落库。
Expected:
1. 点 `+10` → 卡片出现「存不了：+10 只在本机这次会话里生效。」与「重试」；标题区下面不弹整页错误。
2. 恢复接口后点「重试」→ 提示消失，服务端值同步。
3. 正常时点 `+10` → 底部 toast「已 +10 · 撤销」，点撤销回到原值。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/components/TodayCard.tsx apps/web/src/pages/TodayPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 进度写入失败就地提示并可重试"
```

---

### Task 8: 空态与首屏骨架

**Files:**
- Create: `apps/web/src/components/TodaySkeleton.tsx`
- Modify: `apps/web/src/pages/TodayPage.tsx:140-196`（load 收尾加 `firstLoad`）、`686` 空态块
- Test: 无（静态标记），手检代替

**Interfaces:**
- Produces: `<TodaySkeleton />`（无 props）。

- [ ] **Step 1: 写骨架组件**

```tsx
// apps/web/src/components/TodaySkeleton.tsx
export function TodaySkeleton() {
  return (
    <div className="today-skeleton" aria-hidden="true">
      <div className="skeleton-block skeleton-title" />
      <div className="skeleton-block skeleton-sub" />
      <div className="skeleton-block skeleton-strip" />
      {[0, 1, 2].map((index) => (
        <div key={index} className="card skeleton-card">
          <div className="skeleton-row">
            <div className="skeleton-block skeleton-tag" />
            <div className="skeleton-block skeleton-meta" />
          </div>
          <div className="skeleton-block skeleton-line" />
          <div className="skeleton-block skeleton-line skeleton-line-short" />
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: 用现成的 ready 标志接骨架**

`TodayPage.tsx:132` 已有 `const [ready, setReady] = useState(false);`，`load()` 末尾会 `setReady(true)`——**不要新加 firstLoad**。

锚点：文件里现在是这一行

```tsx
      {!ready && items.length === 0 && <p className="muted">正在排今天的清单…</p>}
```

整行替换成：

```tsx
      {!ready && items.length === 0 && <TodaySkeleton />}
```

空态的守卫保持原样不动（现在就是 `{ready && items.length === 0 && (…)}`，骨架与空态天然互斥）。

import 补：`import { TodaySkeleton } from '../components/TodaySkeleton';`

- [ ] **Step 3: 换空态块**

锚点：`<div className="empty-state empty-day">`，它的外层是 `{ready && items.length === 0 && (`。**只替换 `div` 内部**，外层守卫保留。

现在的内容是：

```tsx
        <div className="empty-state empty-day">
          <p className="empty-title">今天还空着</p>
          <p className="muted">从库里抽一条开始，或者点右下角的「+」记件新事。</p>
          {drawButton}
        </div>
```

换成：

```tsx
        <div className="empty-day">
          <svg className="empty-day-icon" viewBox="0 0 56 56" width="56" height="56" aria-hidden="true" fill="none">
            <rect x="9" y="20" width="38" height="26" rx="5" stroke="var(--accent)" strokeWidth="1.4" />
            <path d="M9 33h10l3 5h12l3-5h10" stroke="var(--accent)" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M18 20l4-9h12l4 9" stroke="var(--accent)" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
          <h3 className="empty-title">今天一条没剩</h3>
          <p className="muted">从任务库里挑一条最想做的开始，或者点右下角快速记一条。</p>
          {drawButton}
        </div>
```

- [ ] **Step 4: 骨架与空态样式**

```css
.today-skeleton {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 8px;
}

.skeleton-block {
  border-radius: 6px;
  background: var(--paper-deep);
}

.skeleton-title { width: 148px; height: 34px; }
.skeleton-sub { width: 112px; height: 12px; }
.skeleton-strip { width: 100%; height: 40px; border-radius: 8px; }
.skeleton-card { display: flex; flex-direction: column; gap: 10px; }
.skeleton-row { display: flex; gap: 8px; }
.skeleton-tag { width: 56px; height: 16px; border-radius: 3px; }
.skeleton-meta { width: 48px; height: 10px; border-radius: 3px; }
.skeleton-line { width: 100%; height: 10px; border-radius: 3px; }
.skeleton-line-short { width: 68%; }

.empty-day {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 96px 18px 0;
  text-align: center;
}

.empty-day-icon { color: var(--accent); }

.empty-title {
  margin: 0;
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: var(--type-subtitle);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.empty-day .muted {
  margin: 0;
  max-width: 30ch;
  font-size: var(--type-body);
  line-height: 1.7;
}
```

- [ ] **Step 5: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`。

两条路径分别验：

1. **骨架**：DevTools → Network conditions → 自定义限速（Latency 3000ms），硬刷新 `http://localhost:5173`。首屏应先是骨架子，数据回来后原地替换。
2. **空态**：停服务 → `rm -rf .data` → 重启（库是空的），今日页显示「今天一条没剩」。
Expected: 空态是图标 + 宋体 20px 标题 + 说明 + 柿色抽一条按钮；骨架有 3 张卡，200ms 内替换成真实卡片，不闪空态。

```bash
git add apps/web/src/components/TodaySkeleton.tsx apps/web/src/pages/TodayPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 今日页空态与首屏骨架"
```

---

### Task 9: 抽取等待卡

**Files:**
- Create: `apps/web/src/app/drawPhase.ts`, `apps/web/src/components/DrawingCard.tsx`
- Modify: `apps/web/src/pages/TodayPage.tsx:424-447`（drawButton + drawing 计时）
- Test: `apps/web/test/drawPhase.test.ts`

**Interfaces:**
- Produces: `type DrawPhase = 'candidates' | 'arrange' | 'suggest'`、`drawPhase(elapsedMs: number): DrawPhase`；`<DrawingCard elapsedMs onCancel />`。
- Consumes: 现有 `drawing` 状态（`TodayPage.tsx:90`）。

- [ ] **Step 1: 写阶段测试**

```ts
// apps/web/test/drawPhase.test.ts
import { describe, expect, it } from 'vitest';
import { drawPhase } from '../src/app/drawPhase';

describe('抽取阶段', () => {
  it('前 0.8 秒在筛候选', () => {
    expect(drawPhase(0)).toBe('candidates');
    expect(drawPhase(799)).toBe('candidates');
  });

  it('0.8–2.5 秒在排布', () => {
    expect(drawPhase(800)).toBe('arrange');
    expect(drawPhase(2499)).toBe('arrange');
  });

  it('超过 2.5 秒进入建议', () => {
    expect(drawPhase(2500)).toBe('suggest');
    expect(drawPhase(9000)).toBe('suggest');
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run apps/web/test/drawPhase.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 写实现**

```ts
// apps/web/src/app/drawPhase.ts
export type DrawPhase = 'candidates' | 'arrange' | 'suggest';

export const DRAW_PHASE_AT = { arrange: 800, suggest: 2500 } as const;

export function drawPhase(elapsedMs: number): DrawPhase {
  if (elapsedMs < DRAW_PHASE_AT.arrange) return 'candidates';
  if (elapsedMs < DRAW_PHASE_AT.suggest) return 'arrange';
  return 'suggest';
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run apps/web/test/drawPhase.test.ts`
Expected: 3 条通过。

- [ ] **Step 5: 写等待卡**

```tsx
// apps/web/src/components/DrawingCard.tsx
import { drawPhase } from '../app/drawPhase';

const STEPS = [
  { key: 'candidates', label: '候选' },
  { key: 'arrange', label: '排布' },
  { key: 'suggest', label: '建议' },
] as const;

const PHASE_INDEX: Record<string, number> = { candidates: 0, arrange: 1, suggest: 2 };

export function DrawingCard({ elapsedMs, onCancel }: { elapsedMs: number; onCancel: () => void }) {
  const phase = drawPhase(elapsedMs);
  const active = PHASE_INDEX[phase];
  const seconds = Math.min(15, Math.max(1, Math.round(elapsedMs / 1000)));

  return (
    <article className="card drawing-card">
      <div className="card-head card-head-static">
        <span className="tag tag-accent">抽取中</span>
        <span className="muted">AI 排序</span>
        <span className="drawing-eta">约 {seconds} 秒</span>
      </div>
      <p className="muted drawing-copy">正在看候选、今天剩下的空档，还有最近 7 天的完成情况。</p>
      <div className="drawing-steps">
        {STEPS.map((step, index) => (
          <span key={step.key} className={index <= active ? 'drawing-step is-on' : 'drawing-step'}>
            <span className="drawing-dot" />
            {step.label}
          </span>
        ))}
      </div>
      <div className="progress-line-track">
        <span className="progress-line-fill" style={{ width: `${Math.min(92, 18 + elapsedMs / 40)}%` }} />
      </div>
      <div className="skeleton-block skeleton-line" />
      <div className="card-actions card-actions-primary">
        <button type="button" className="btn" onClick={onCancel}>
          取消
        </button>
      </div>
    </article>
  );
}
```

- [ ] **Step 6: 页面接上**

`TodayPage.tsx` 里：

```tsx
  const [drawStartedAt, setDrawStartedAt] = useState<number | null>(null);
  const [drawElapsed, setDrawElapsed] = useState(0);
```

`drawButton` 的 `onClick` 内，`setDrawing(true)` 之后加 `setDrawStartedAt(Date.now());`；`finally` 里加 `setDrawStartedAt(null); setDrawElapsed(0);`。

加计时副作用：

```tsx
  useEffect(() => {
    if (drawStartedAt === null) {
      return;
    }
    const timer = window.setInterval(() => setDrawElapsed(Date.now() - drawStartedAt), 250);
    return () => window.clearInterval(timer);
  }, [drawStartedAt]);
```

清单上方渲染：

```tsx
      {drawing && <DrawingCard elapsedMs={drawElapsed} onCancel={() => setDrawing(false)} />}
```

（`setDrawing(false)` 只收卡片，不打断已在途的请求；请求回来仍会刷新清单。）

取消后按钮文案保持「去库里抽新的」。

CSS：

```css
.drawing-eta {
  margin-left: auto;
  color: var(--muted);
  font-size: var(--type-meta);
  font-variant-numeric: tabular-nums;
}

.drawing-copy {
  margin: 8px 0 2px;
  line-height: 1.6;
}

.drawing-steps {
  display: flex;
  gap: 14px;
  margin: 6px 0 8px;
}

.drawing-step {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--muted);
  font-size: var(--type-label);
}

.drawing-step.is-on {
  color: var(--accent);
}

.drawing-dot {
  width: 6px;
  height: 6px;
  border-radius: 3px;
  background: var(--line-strong);
}

.drawing-step.is-on .drawing-dot {
  background: var(--accent);
}

.tag-accent {
  background: var(--accent-soft);
  color: var(--accent);
}
```

- [ ] **Step 7: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`。

放大等待时间：DevTools → Network conditions → 自定义限速 3s 延迟（或 Service Worker 关掉后直接限速），再点「去库里抽新的」。
Expected: 出现抽取中卡片，步骤条随时间推进「候选 → 排布 → 建议」，进度条爬升；15 秒上限；点取消只收卡片，请求回来清单照样更新。

```bash
git add apps/web/src/app/drawPhase.ts apps/web/test/drawPhase.test.ts apps/web/src/components/DrawingCard.tsx apps/web/src/pages/TodayPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 抽取等待卡与阶段反馈"
```

---

### Task 10: 可重试的失败面板

**Files:**
- Create: `apps/web/src/components/ErrorPanel.tsx`
- Modify: `apps/web/src/pages/TodayPage.tsx`（`error` 渲染处）、`apps/web/src/pages/PoolPage.tsx:433`
- Test: 无（展示组件），手检代替

**Interfaces:**
- Produces: `<ErrorPanel message={string} onRetry={() => void} />`。
- Consumes: 各页已有的 `error` 状态与 `load` 函数。

- [ ] **Step 1: 写组件**

```tsx
// apps/web/src/components/ErrorPanel.tsx
export function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="error-panel" role="alert">
      <div className="error-panel-head">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none">
          <path
            d="M6.5 17.2a4.1 4.1 0 0 1 .5-8.1 5.3 5.3 0 0 1 10.1-1.2 3.7 3.7 0 0 1 .6 9.3"
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path d="M3.6 20.6l16.8-17" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className="error-panel-title">连不上服务端</span>
      </div>
      <p className="error-panel-copy">{message}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        重试
      </button>
    </div>
  );
}
```

- [ ] **Step 2: 两页替换**

`TodayPage.tsx` 与 `PoolPage.tsx` 里所有 `{error !== null && <p className="notice notice-error">{error}</p>}` 换成：

```tsx
      {error !== null && <ErrorPanel message={error} onRetry={() => void load()} />}
```

`TodayPage` 的 load 需要按现有签名包一层（`void withLoading(load).catch(...)`）：

```tsx
      {error !== null && <ErrorPanel message={error} onRetry={() => void withLoading(load).catch((reason: unknown) => setError(toUserMessage(reason)))} />}
```

import 补 `import { ErrorPanel } from '../components/ErrorPanel';`。

- [ ] **Step 3: 样式**

```css
.error-panel {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  margin: 12px 0;
  padding: 14px;
  border: 1px solid var(--danger-soft);
  border-radius: var(--radius-card);
  background: var(--surface);
}

.error-panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.error-panel-title {
  color: var(--ink);
  font-size: 13px;
  font-weight: 500;
}

.error-panel-copy {
  margin: 0;
  color: var(--muted);
  font-size: var(--type-body);
  line-height: 1.6;
}
```

- [ ] **Step 4: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，停掉服务端。
Expected: 今日与任务库顶部出现「连不上服务端 + 具体原因 + 重试」的卡片；点重试重新拉数据；设置页与固定项页仍是旧的行内提示（本期不改）。

```bash
git add apps/web/src/components/ErrorPanel.tsx apps/web/src/pages/TodayPage.tsx apps/web/src/pages/PoolPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 接口失败改可重试面板"
```

---

## Phase C · 其余四页

### Task 11: 任务库

**Files:**
- Modify: `apps/web/src/components/PoolTaskCard.tsx:96`（进度环）、`apps/web/src/pages/PoolPage.tsx:256-320`（标题/搜索/筛选）
- Delete: `apps/web/src/components/ProgressRing.tsx`
- Test: 无（样式与结构），手检代替

**Interfaces:**
- Consumes: Task 2 的 `.progress-line*`、`.chip`、`.section-title`；Task 10 的 `ErrorPanel`。

- [ ] **Step 1: 卡片换进度条**

`PoolTaskCard.tsx:96` 的 `<ProgressRing value={task.progress} />` 换成：

```tsx
        <div className="progress-line">
          <span className="progress-line-label">进度</span>
          <span className="progress-line-value">{task.progress}%</span>
          <span className="progress-line-track">
            <span className="progress-line-fill" style={{ width: `${task.progress}%` }} />
          </span>
        </div>
```

删掉 `import { ProgressRing } from './ProgressRing';`。

- [ ] **Step 2: 删组件**

```bash
git rm apps/web/src/components/ProgressRing.tsx
```

Run: `grep -rn "ProgressRing" apps/web/src` → 无输出。

- [ ] **Step 3: 标题区对齐设计**

`PoolPage.tsx` 的标题与说明保留，外面包一层：

```tsx
      <div className="page-head">
        <div className="page-head-main">
          <h2 className="page-title">任务库</h2>
          <p className="page-sub">在库 {tasks.length} 条 · 滞留 {staleIds.size} 条</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setFormOpen(true)}>
          记一条
        </button>
      </div>
```

（`setFormOpen` 是 `PoolPage.tsx:428` 现有新增表单的开关，不要新建状态。）

原 `<p className="page-description">…</p>` 保留在标题区下方。

- [ ] **Step 4: 搜索与标签条收紧**

```css
.search-row {
  display: flex;
  gap: 8px;
  margin: 10px 0 8px;
}

.search-input {
  min-height: 38px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  font-size: var(--type-body);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0 4px;
}

.item-tabs {
  margin: 2px 0 8px;
}

.tag-bar .chip {
  min-height: 26px;
  padding: 2px 10px;
  border-radius: 4px;
  background: var(--paper-deep);
  border-color: transparent;
}

.tag-bar .chip-on {
  background: var(--accent-soft);
  border-color: transparent;
  color: var(--accent);
}
```

- [ ] **Step 5: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，视口 390×844 对照 `docs/redesign/03-pool.png`。
Expected: 标题区右上「记一条」柿色按钮；卡片带 3px 进度条；标签条是纸深小方片，选中为柿浅；筛选 pill 圆角 15。

```bash
git add apps/web/src/components/PoolTaskCard.tsx apps/web/src/pages/PoolPage.tsx apps/web/src/styles/global.css
git commit -m "style(web): 任务库对齐纸感清单版式"
```

---

### Task 12: 固定项

**Files:**
- Modify: `apps/web/src/pages/RoutinesPage.tsx:222-270`（卡片标记）, `apps/web/src/styles/global.css:1712-1790`（`固定项打卡清单` 段）
- Test: 无（样式），手检代替

**Interfaces:**
- Consumes: Task 1 的 `--ok-soft` / `--danger-soft`，Task 2 的 `.tag` / `.section-title`。

- [ ] **Step 1: 卡片信息重排（整块替换）**

`RoutinesPage.tsx:222-258` 从 `<article key={routine.id} …>` 到那段 `notice` 的 `)}` 结束，替换成：

```tsx
        <article key={routine.id} className="card card-routine">
          <h3 className="card-title">{routine.title}</h3>
          <div className="card-head">
            <span className="tag tag-accent">{cycleText(routine)}</span>
            {routine.category !== null && <span className="tag">{routine.category}</span>}
            {routine.fixedTime !== null && <span className="muted">建议 {routine.fixedTime}</span>}
            {routine.status === 'archived' && <span className="muted">已归档</span>}
            <div className="card-tools">
              <button
                type="button"
                className="btn btn-sm"
                aria-expanded={openCards[routine.id] === true}
                onClick={() => setOpenCards((current) => ({ ...current, [routine.id]: current[routine.id] !== true }))}
              >
                {openCards[routine.id] === true ? '收起' : '设置'}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setPendingDemote(routine)}>
                降级
              </button>
              <button type="button" className="btn btn-sm btn-danger" onClick={() => setPendingDelete(routine)}>
                删除
              </button>
            </div>
          </div>
          <div className="routine-foot">
            <span className="routine-skip">
              近 {SKIP_WINDOW_DAYS} 天跳过 {skips[routine.id] ?? 0} 次
            </span>
            {(skips[routine.id] ?? 0) >= threshold && (
              <button type="button" className="routine-demote" onClick={() => setPendingDemote(routine)}>
                降级为弹性
              </button>
            )}
          </div>
```

原 `{skips[...] !== undefined && <p className="muted">…隐藏…</p>}` 与 `notice` 提示块都被上面这段取代，删掉；`{openCards[routine.id] === true && (<> … </>)}` 展开设置那段原样接在后面，不要动。

- [ ] **Step 2: 样式**

```css
.card-routine .card-title {
  margin: 0 0 2px;
  font-size: var(--type-card-title);
}

.card-routine .card-head {
  gap: 6px;
}

.routine-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}

.routine-skip {
  color: var(--muted);
  font-size: var(--type-label);
}

.routine-demote {
  border: none;
  background: none;
  color: var(--accent);
  font-size: var(--type-label);
  cursor: pointer;
}

.tag-accent {
  background: var(--accent-soft);
  color: var(--accent);
}

.card-tools .btn {
  min-height: 30px;
  padding: 4px 8px;
  font-size: var(--type-meta);
}
```

（`.tag-accent` 若 Task 9 已经定义，只保留一处。）

- [ ] **Step 3: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，固定项页在 390×844 下对照 `docs/redesign/04-routines.png`。
Expected: 标题 16px 宋体在上、周期是柿浅小标签；底部「近 N 天跳过 X 次」与柿色「降级为弹性」同一行；设置/降级/删除仍是 30px 小按钮。

```bash
git add apps/web/src/pages/RoutinesPage.tsx apps/web/src/styles/global.css
git commit -m "style(web): 固定项卡片信息重排"
```

---

### Task 13: 统计复盘

**Files:**
- Create: `apps/web/src/app/barGeometry.ts`
- Modify: `apps/web/src/pages/StatsPage.tsx:130-170`（周卡片列表改柱状图）, `apps/web/src/styles/global.css`（统计段追加）
- Test: `apps/web/test/barGeometry.test.ts`

**Interfaces:**
- Produces: `barHeight(value: number, max: number, maxHeight?: number, minHeight?: number): number`。
- Consumes: `weeks: WeeklyCompletion[]`（已有）与 `health`（已有）。

- [ ] **Step 1: 写柱高测试**

```ts
// apps/web/test/barGeometry.test.ts
import { describe, expect, it } from 'vitest';
import { barHeight } from '../src/app/barGeometry';

describe('柱高', () => {
  it('最大值顶满', () => {
    expect(barHeight(5, 5)).toBe(96);
  });

  it('0 值也有一根可点的底线', () => {
    expect(barHeight(0, 5)).toBe(6);
  });

  it('线性插值', () => {
    expect(barHeight(3, 5)).toBe(60);
  });

  it('max 为 0 时不炸', () => {
    expect(barHeight(0, 0)).toBe(6);
  });

  it('超过 max 被夹住', () => {
    expect(barHeight(9, 5)).toBe(96);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run apps/web/test/barGeometry.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 写实现**

```ts
// apps/web/src/app/barGeometry.ts
export function barHeight(value: number, max: number, maxHeight = 96, minHeight = 6): number {
  if (max <= 0) {
    return minHeight;
  }
  const ratio = Math.max(0, Math.min(1, value / max));
  return Math.round(minHeight + ratio * (maxHeight - minHeight));
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run apps/web/test/barGeometry.test.ts`
Expected: 5 条通过。

- [ ] **Step 5: 换成柱状图卡**

`StatsPage.tsx` 组件 `return` 之前先算一次最大值：

```tsx
  const maxDrawn = Math.max(...weeks.map((week) => week.drawnCount), 1);
```

再把 `{weeks.map((week) => (…))}` 整块周卡片替换成一张图卡（保留 `weeks.length === 0` 的空态）：

```tsx
      {weeks.length > 0 && (
        <article className="card chart-card">
          <div className="card-head card-head-static">
            <span className="muted">每周完成量</span>
            <span className="chart-total">
              共 {weeks.reduce((sum, week) => sum + week.completedCount, 0)} 条
            </span>
          </div>
          <div className="chart-bars">
            {weeks.map((week, index) => {
              const isLast = index === weeks.length - 1;
              return (
                <div key={week.weekStart} className="chart-bar-col">
                  <span className="chart-bar-value">{week.completedCount}</span>
                  <span
                    className={isLast ? 'chart-bar is-current' : 'chart-bar'}
                    style={{ height: barHeight(week.completedCount, maxDrawn) }}
                  />
                  <span className="chart-bar-label">{week.weekStart.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </article>
      )}
```

import 补 `import { barHeight } from '../app/barGeometry';`

- [ ] **Step 6: 样式**

```css
.chart-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.chart-total {
  margin-left: auto;
  color: var(--muted);
  font-size: var(--type-meta);
  font-variant-numeric: tabular-nums;
}

.chart-bars {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  height: 150px;
}

.chart-bar-col {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.chart-bar {
  display: block;
  width: 100%;
  border-radius: 4px;
  background: var(--paper-deep);
}

.chart-bar.is-current {
  background: var(--accent);
}

.chart-bar-value {
  color: var(--muted);
  font-size: var(--type-label);
  font-variant-numeric: tabular-nums;
}

.chart-bar-label {
  color: var(--muted);
  font-size: var(--type-label);
  font-variant-numeric: tabular-nums;
}
```

- [ ] **Step 7: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，统计页在 390×844 下对照 `docs/redesign/05-stats.png`。
Expected: 一张柱状图卡（最近一周柿色、其余纸深），下面库健康度与今天打过的卡；区间 chip 切换后柱数变化；无记录时仍是空态文案。

```bash
git add apps/web/src/app/barGeometry.ts apps/web/test/barGeometry.test.ts apps/web/src/pages/StatsPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 统计页改周柱状图"
```

---

### Task 14: 日程

**Files:**
- Create: `apps/web/src/components/DateStrip.tsx`
- Modify: `apps/web/src/pages/SchedulePage.tsx:217-260`（标题区与日期条）、`400-440`（时间线卡与接下来 7 天）
- Test: 无（组件展示），手检代替

**Interfaces:**
- Produces: `<DateStrip date={string} onChange={(next: string) => void} />`（7 天，选中项高亮）。
- Consumes: 现有 `date` 状态与 `shiftDate` 工具。

- [ ] **Step 1: 写日期条**

```tsx
// apps/web/src/components/DateStrip.tsx
const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

function shift(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days)).toISOString().slice(0, 10);
}

/** 以 date 所在周为一条：周一到周日。 */
export function DateStrip({ date, onChange }: { date: string; onChange: (next: string) => void }) {
  const base = new Date(`${date}T00:00:00Z`);
  const offset = (base.getUTCDay() + 6) % 7;
  const monday = shift(date, -offset);
  const days = Array.from({ length: 7 }, (_, index) => shift(monday, index));

  return (
    <div className="date-strip" role="group" aria-label="选择日期">
      {days.map((day) => {
        const value = new Date(`${day}T00:00:00Z`);
        const on = day === date;
        return (
          <button
            key={day}
            type="button"
            className={on ? 'date-cell date-cell-on' : 'date-cell'}
            aria-pressed={on}
            onClick={() => onChange(day)}
          >
            <span className="date-cell-week">{WEEKDAY_SHORT[value.getUTCDay()]}</span>
            <span className="date-cell-day">{value.getUTCDate()}</span>
          </button>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 2: 页面接入**

`SchedulePage.tsx` 标题区改成：

```tsx
      <div className="page-head">
        <div className="page-head-main">
          <h2 className="page-title">日程</h2>
          <p className="page-sub">{dayLabel(date)} · {blocks.length} 段忙碌</p>
        </div>
        <button type="button" className="btn" onClick={() => titleRef.current?.focus()}>
          加一段
        </button>
      </div>
      <DateStrip date={date} onChange={setDate} />
```

import 补 `import { DateStrip } from '../components/DateStrip';`（`dayLabel` 与 `setDate` 在文件里已有）。

- [ ] **Step 3: 样式**

```css
.date-strip {
  display: flex;
  gap: 7px;
  margin: 10px 0 12px;
}

.date-cell {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 56px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink-2);
  cursor: pointer;
}

.date-cell-week {
  color: var(--muted);
  font-size: var(--type-label);
}

.date-cell-day {
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}

.date-cell-on {
  border-color: transparent;
  background: var(--accent-soft);
  color: var(--accent);
}

.date-cell-on .date-cell-week {
  color: var(--accent);
}
```

「接下来 7 天」的列表壳：

```css
.card-list {
  padding: 2px 14px;
}

.upcoming-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 40px;
  padding: 0;
  border: none;
  border-bottom: 1px solid var(--line);
  background: none;
  color: var(--ink-2);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.card-list .upcoming-row:last-child {
  border-bottom: none;
}

.upcoming-row .muted {
  margin-left: auto;
}
```

- [ ] **Step 4: 时间线卡与接下来 7 天对齐**

`SchedulePage.tsx:401-409` 现在是：

```tsx
      {blocks.length > 0 && (
        <>
          <h3 className="section-title">这天的时间线</h3>
          <DayTimeline
            entries={[]}
            busy={blocks}
            now={date === today ? now : undefined}
            onSelect={() => {}}
          />
        </>
      )}
```

换成：

```tsx
      {blocks.length > 0 && (
        <article className="card">
          <div className="card-head card-head-static">
            <span className="muted">这天的时间线</span>
            <span className="muted">{blockSpan}</span>
          </div>
          <div className="timeline-wrap">
            <DayTimeline
              entries={[]}
              busy={blocks}
              now={date === today ? now : undefined}
              onSelect={() => {}}
            />
          </div>
        </article>
      )}
```

「接下来 7 天」的小标题保留 `.section-title`；下面的 `upcoming.map` 外面包一层 `<div className="card card-list">`，`.upcoming-row` 改成 40px 行高 + 底部发丝线（`border-bottom: 1px solid var(--line)`，最后一行 `border-bottom: none`）。数据与 `setDate(row.date)` 行为都不改。

- [ ] **Step 5: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，日程页 390×844 对照 `docs/redesign/02-schedule.png`。
Expected: 标题下有 7 天日期条，选中 18 号为柿浅；时间线在发丝卡内；换日期时日期条与列表同步；录入忙碌时段的表单仍能展开、保存。

```bash
git add apps/web/src/components/DateStrip.tsx apps/web/src/pages/SchedulePage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 日程页日期条与时间线卡"
```

---

## Phase D · 收口

### Task 15: 确认弹窗列未完成条目

**Files:**
- Modify: `apps/web/src/components/ConfirmDialog.tsx:1-39`, `apps/web/src/pages/TodayPage.tsx`（今日完成弹窗调用处）, `apps/web/src/styles/global.css:1002-1050`（弹层段）
- Test: 无（展示组件），手检代替

**Interfaces:**
- Produces: `ConfirmDialogProps.details?: string[]`（只加可选字段，其他调用点不受影响）。

- [ ] **Step 1: 组件加 details**

```tsx
interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  details?: string[];
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}
```

渲染 `</p>` 之后：

```tsx
        {details !== undefined && details.length > 0 && (
          <ul className="dialog-details">
            {details.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
```

- [ ] **Step 2: 今日完成传条目**

找到 `setConfirmClose(true)` 对应的 `<ConfirmDialog …>`（今日完成那一个），补：

```tsx
          details={items
            .filter((item) => item.task.progress < 100)
            .map((item) => `${item.task.title} · ${item.task.progress}%`)}
```

- [ ] **Step 3: 样式**

```css
.dialog-details {
  margin: 12px 0 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--paper-deep);
  color: var(--ink-2);
  font-size: var(--type-meta);
  line-height: 1.6;
  list-style: none;
}

.dialog-details li + li {
  margin-top: 4px;
}

.dialog {
  border-radius: 12px;
  box-shadow: 0 12px 28px -8px rgb(0 0 0 / 28%);
}
```

- [ ] **Step 4: 手检 + 提交**

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，点「今日完成」（清单里有未完成条目）。
Expected: 弹窗里列出「标题 · 进度」逐条；没有未完成条目时不显示这块；删除固定项等其他弹窗样式不受影响。

```bash
git add apps/web/src/components/ConfirmDialog.tsx apps/web/src/pages/TodayPage.tsx apps/web/src/styles/global.css
git commit -m "feat(web): 结束今天的确认弹窗列未完成条目"
```

---

### Task 16: 夜间/窄屏复核与文档

**Files:**
- Modify: `apps/web/src/styles/global.css`（夜间块、`max-width: 480px` 块）、`README.md`（设计小节）、`docs/screenshots/today.png`
- Test: 全量 `npm test`

- [ ] **Step 1: 夜间块补新控件**

夜间块里追加：

```css
  .toast {
    background: color-mix(in srgb, var(--ink) 92%, black);
    color: var(--paper);
  }

  .app-tabs-pill {
    background: var(--surface);
    border-color: var(--line-strong);
  }

  .chart-bar {
    background: var(--paper-deep);
  }

  .chart-bar.is-current {
    background: var(--accent);
  }
```

- [ ] **Step 2: 窄屏块复核**

`@media (max-width: 480px)` 内加：

```css
  .date-strip {
    gap: 5px;
  }

  .date-cell {
    min-height: 52px;
  }

  .app-tabs {
    padding-right: calc(14px + env(safe-area-inset-right));
    padding-left: calc(14px + env(safe-area-inset-left));
  }
```

Run: `ELASTIC_REMINDER_DATA_DIR=$PWD/.data npm run dev`，DevTools 依次看 390×844、430×932、iPad 768（`--shell` 600 居中）与夜间模拟。
Expected: 三种宽度下 Tab 标签不换行；胶囊栏不被安全区压住；夜间卡片是深色卡面、文字对比度 ≥ 4.5。

同一次里还要扫这三个**不在设计范围、但被全局 `.btn` / `.card` 波及**的页面：设置、运维（`#admin` 入口）、AI 对话（点右上 AI）。
Expected: 三页都能正常打开、不横向滚动、按钮文字不截断；AI 对话的输入框与消息气泡不被新圆角挤坏。

键盘走一遍：Tab 键从头部「AI」→ 内容区焦点有序，胶囊 Tab 六项都能回车切换，焦点环可见（`:focus-visible` 用柿色，别被 `overflow: hidden` 裁掉）；toast 是 `role="status"`，不需要抢焦点。

- [ ] **Step 3: 全量测试、类型与构建**

Run: `npm test && npm run typecheck && npm run build -w @elastic-reminder/web`
Expected: vitest 全绿（含新增 6 个测试文件）；typecheck 无输出错误；Vite 构建成功、没有 CSS 解析告警。

- [ ] **Step 4: 刷截图**

用 ego-browser 打开 `http://localhost:5173`，视口设 **390×844、DPR 2**，截今日页首屏（滚到顶部再截），存成 `docs/screenshots/today.png`。

README 里这张图是按 `width="360"` 显示的，导出的 2 倍图不用缩——保持原图，让 `srcset`/宽度属性去缩。

Expected: 截图里能看到大标题、摘要条、固定项卡与至少一张任务卡；Tab 栏六项完整。

- [ ] **Step 5: README 加设计小节**

在「目录结构」之后插入：

```markdown
## 设计

界面口径见 [docs/redesign/README.md](docs/redesign/README.md)，五个主屏与八张状态稿在 `docs/redesign/*.png`。颜色、圆角、字号一律取 `apps/web/src/styles/global.css` 的 `:root` 令牌；`apps/web/test/designTokens.test.ts` 会挡住令牌被改散。
```

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/styles/global.css README.md docs/screenshots/today.png
git commit -m "docs: 补设计口径与新版今日页截图"
```

---

### Task 17: 设计稿回写 6 个 Tab

**Files:** Ardot 文件 `759320568519065`（页面「组件」与五张主屏），`docs/redesign/*.png`（重出）

**Interfaces:**
- Consumes: `mcp__ardot-remote__batch_edit` / `export_nodes`。
- Produces: Tab 栏组件多一个「日程」项，主屏 02 日程的选中态改到日程上。

- [ ] **Step 0: 预检**

先确认文件与节点都还在，再动手改：

```js
output(FetchFileInfo(), "file");
const pill = Search([{ name: "胶囊" }], "2:1");
output(pill.nodes.map((n) => n.id), "pill");
```

Expected: `fileId` 是 `759320568519065`；`pill` 里含 `2:27`。任一不符就停下来问，不要按旧 id 硬改。

- [ ] **Step 1: 给组件加第 6 项**

「组件」页（`2:1`）里 Tab 胶囊是 `2:27`，现有五项：`2:28` 今日 / `2:33` 任务库 / `2:38` 固定项 / `2:45` 统计 / `2:49` 设置；文字节点 `2:32` / `2:37` / `2:44` / `2:48` / `2:54`。

在胶囊下追加一项（与现有项同构），再插图标与文字，最后把它挪到第 2 位：

```js
const item = I("2:27", { type: "frame", name: "Tab 日程", width: "fill_container", height: "fill_container", layout: "vertical", gap: 3, primaryAxisAlignItems: "CENTER", counterAxisAlignItems: "CENTER", fills: [], cornerRadius: 26 });
const icon = I(item, { type: "frame", name: "日程图标", layout: "none", width: 18, height: 18, svg: "<svg width='18' height='18' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg' fill='none'><rect x='3.5' y='5' width='17' height='15.5' rx='3' stroke='#8B8172' stroke-width='1.5'/><path d='M8 3v4M16 3v4M3.5 10h17' stroke='#8B8172' stroke-width='1.5' stroke-linecap='round'/></svg>" });
const label = I(item, { type: "text", name: "日程文字", content: "日程", fontSize: 10, fontName: { family: "Noto Sans SC", style: "Medium" }, fill: "#8B8172" });
M(item, "2:27", 1);
```

把 `item` / `icon` / `label` 三个返回值 `output(...)` 出来，Step 2 的选中态要用它们的真实 id 替换 `<新日程项 id>` 与 `<新日程文字 id>`。

- [ ] **Step 2: 改选中态**

02 日程那张屏（`2:3`），Tab 实例是 `2:236`：

```js
U("2:236;2:28", { fill: "#FFFDF7" });   // 今日项恢复未选中
U("2:236;2:32", { fill: "#8B8172" });   // 今日文字恢复淡墨
U("2:236;" + itemId, { fill: "#F0DDCD" });   // itemId = Step 1 里 I("2:27", …) 的返回值
U("2:236;" + labelId, { fill: "#A34A24" });  // labelId = Step 1 里日程文字节点的返回值
```

`itemId` / `labelId` 是上一轮 `output()` 里拿到的真实 id（形如 `2:1109`），拼成实例路径时保留分号，不要自己编。

其余主屏（`2:2` 今日、`2:4` 任务库、`2:5` 固定项、`2:6` 统计）与状态页不动——组件加项后，这些屏里的 Tab 实例会自动多出「日程」，各自原来的高亮保持不变。

同时改口径文档 `docs/redesign/README.md`：把「底部胶囊五 Tab（今日 / 任务库 / 固定项 / 统计 / 设置）」改成「六 Tab（今日 / 任务库 / 日程 / 固定项 / 统计 / 设置）」，并删掉「日程是今日的下钻页」那句。

- [ ] **Step 3: 重出主屏图**

对 `2:2`–`2:6` 各 export 一次（scale 2），`2:7` 设计系统用 scale 1.5；把返回的签名 URL 逐个 curl 成 `docs/redesign/01-today.png` … `05-stats.png`、`design-system.png`。

Expected: 五张手机稿的 Tab 栏都是 6 项，日程那张高亮在「日程」。

- [ ] **Step 4: 把拼图脚本入库并重拼总览**

新建 `docs/redesign/montage.py`（Pillow 由 DSH 的 Python 运行时提供，字体用 macOS 自带 Songti / Hiragino）：

```python
"""把 docs/redesign 下的单屏 PNG 拼成一张总览图。"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter

PHONE_W, GAP, MARGIN, DS_W = 570, 40, 70, 1860
FILES = ["01-today.png", "02-schedule.png", "03-pool.png", "04-routines.png", "05-stats.png"]
NAMES = ["今日", "日程", "任务库", "固定项", "统计"]

phones = []
for name in FILES:
    image = Image.open(f"docs/redesign/{name}").convert("RGBA")
    phones.append(image.resize((PHONE_W, round(image.height * PHONE_W / image.width)), Image.LANCZOS))

PH = phones[0].height
W = PHONE_W * 5 + GAP * 4 + MARGIN * 2
TOP = 196
DS_TOP = TOP + PH + 80
ds = Image.open("docs/redesign/design-system.png").convert("RGBA")
ds = ds.resize((DS_W, round(ds.height * DS_W / ds.width)), Image.LANCZOS)
H = DS_TOP + ds.height + MARGIN

bg = Image.new("RGBA", (W, H), (237, 228, 213, 255))
draw = ImageDraw.Draw(bg)
title = ImageFont.truetype("/System/Library/Fonts/Supplemental/Songti.ttc", 46, index=1)
sub = ImageFont.truetype("/System/Library/Fonts/Hiragino Sans GB.ttc", 22, index=0)
label_font = ImageFont.truetype("/System/Library/Fonts/Hiragino Sans GB.ttc", 24, index=2)

draw.text((MARGIN, 52), "弹性任务清单 · 重设计", font=title, fill=(31, 27, 21, 255))
draw.text((MARGIN + 4, 116), "纸感清单·精炼版 · 390 × 844 手机端五屏 + 设计系统", font=sub, fill=(110, 100, 86, 255))
draw.line([(MARGIN, 166), (W - MARGIN, 166)], fill=(213, 201, 179, 255), width=1)

shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
pen = ImageDraw.Draw(shadow)
for index in range(5):
    x = MARGIN + index * (PHONE_W + GAP)
    pen.rounded_rectangle([x + 2, TOP + 16, x + PHONE_W + 2, TOP + PH + 16], radius=40, fill=(60, 50, 34, 40))
bg.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(18)))

def rounded(image, radius):
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, image.width - 1, image.height - 1], radius=radius, fill=255)
    out = image.copy()
    out.putalpha(mask)
    return out

for index, image in enumerate(phones):
    x = MARGIN + index * (PHONE_W + GAP)
    bg.alpha_composite(rounded(image, 40), (x, TOP))
    pen = ImageDraw.Draw(bg)
    pen.rounded_rectangle([x, TOP, x + PHONE_W - 1, TOP + PH - 1], radius=40, outline=(213, 201, 179, 255), width=2)
    width = pen.textlength(NAMES[index], font=label_font)
    pen.text((x + (PHONE_W - width) / 2, TOP + PH + 22), NAMES[index], font=label_font, fill=(74, 67, 57, 255))

bg.alpha_composite(ds, ((W - DS_W) // 2, DS_TOP))
bg.convert("RGB").save("docs/redesign/contact-sheet.png", optimize=True)
print("contact-sheet.png", bg.size)
```

先用 `load_workspace_dependencies` 取本机 Python 路径，再跑（别抄别人的绝对路径）：

```bash
"<load_workspace_dependencies 返回的 python>" docs/redesign/montage.py
```

Expected: 输出 `contact-sheet.png (3150, 2660)` 一类的尺寸，总览里六项 Tab 可见。

- [ ] **Step 5: 提交**

```bash
git add docs/redesign
git commit -m "docs(design): 设计稿 Tab 栏补日程项"
```

---

## 验收口径（全部任务完成后）

- 在 `feat/paper-design` 分支上，Task 0 到 Task 17 各有一个提交，提交信息按 `style(web):` / `feat(web):` / `docs:` 前缀。
- `npm test` 全绿，新增 6 个测试文件、**42 条用例**（契约 24 / toast 4 / 日期 3 / 进度文案 3 / 抽取阶段 3 / 柱高 5）；总数从基线 719 涨到 **761 通过 + 1 跳过**。
- `npm run typecheck` 无错；`npm run build -w @elastic-reminder/web` 成功。
- 390×844 下逐屏对照 `docs/redesign/01-today.png`、`02-schedule.png`、`03-pool.png`、`04-routines.png`、`05-stats.png`：标题字阶、卡片发丝线、进度条、胶囊 Tab 一致。
- 八张状态逐条手测：空态、骨架、抽取等待、保存失败、连不上、toast、下拉换一条、完成确认。
- 状态手测按各任务里给的 DevTools 手法做（Offline 造写失败、自定义限速造等待、清库造空态），不是“看一眼像就行”。
- TSX 里没有裸色值：`grep -rn "#[0-9a-fA-F]\{6\}" apps/web/src --include=*.tsx` 现在就是 0 行，改完还是 0 行（图标一律用 `var(--…)`）。
- 夜间与 430/768 宽各看一遍，无横向滚动、无遮挡；设置 / 运维 / AI 对话三页没被全局控件改动打坏。
