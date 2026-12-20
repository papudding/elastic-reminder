# 桌面端响应式改造实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 同一个页面地址按实际窗口宽度自动显示手机端或桌面端布局；窗口跨过断点时即时切换，不刷新、不丢当前页签和未提交输入。

**Architecture:** 断点只由 CSS 布局视口的媒体查询决定，不判断设备、不保存模式。`AppShell` 同时渲染手机底部导航和桌面侧栏，由 CSS 只显示一套；页面组件只挂载一份，用包裹容器和 CSS Grid 在桌面改排为双栏，在 1024–1279px 纵向堆叠，在 <1024px 保持现有手机排版。新增桌面 CSS 单独放在 `desktop.css`，在 `global.css` 之后导入。

**Tech Stack:** React 19、TypeScript、Vite 8、现有原生 CSS、Vitest（Node 环境）。不新增依赖。

**Spec:** [docs/desktop-redesign/README.md](../../desktop-redesign/README.md)（桌面视觉与 1440×900 原稿）；本计划只实现其中的响应式外壳与现有功能的布局重排，不补齐设计稿里尚无数据来源的新模块。

## 交接快照（2026-12-20，新会话先读）

新会话看不到上一轮聊天。本节是交接摘要；如果后文和这里冲突，以用户最新指示为准。

### 谁确认了什么

| 项目 | 状态 | 依据 |
| --- | --- | --- |
| 桌面端做完整六屏：今日、日程、任务库、固定项、统计复盘、设置 | 用户已确认 | 用户选择「完整桌面套件」 |
| 布局走 A · 侧栏工作台，不做顶栏导览或手机壳加情境栏 | 用户已确认 | 用户选择「A · 侧栏工作台（推荐）」 |
| 手机 / 桌面必须在同一个地址按实际窗口大小切换 | 用户明确要求 | 用户原话：「我希望能根据实际访问的窗口大小动态显示桌面端/手机端」 |
| 1024 / 1280 两个断点和三档布局；1024–1279 用 72px 图标侧栏、情境栏下移 | 本计划的技术选择，待用户确认 | 用户选完布局后只要求出方案；没有逐项确认断点值 |
| 本轮只做响应式外壳与现有功能的布局重排，不新增桌面稿里设计的数据模块 | 本计划的范围假设，待用户确认 | 用户没有明确说「只做布局」；设计稿里的周打卡矩阵、完成率、KPI 目前无数据来源 |
| 桌面端沿用现有控件、字号和文案，不把页面标题改成 44px、正文改成 14px 等 | 本计划的范围假设，待用户确认 | 设计稿有这些数字，本计划没有对应任务 |

**开工前先向用户复述最后三行，确认一次再动手。** 不要重复问已经确认的方向 A 与完整六屏。若用户要「按桌面设计稿完整还原」，那是另一份更大的计划（样式体系 + 新数据模块），不能假装是这几条任务里顺手做完的。

**默认执行口径（用户未另行推翻时）：** 断点按 1024 / 1280；桌面端主要验收外壳、列宽、并排关系与现有功能，视觉继续使用「纸感清单·精炼版」现有 token 与控件；不新增数据模块。这一口径下的像素目标是「1440×900 设计基准列宽」，不是「逐像素复刻设计板」。

### 每屏的现有组件映射（本轮实际要做到的）

设计板是布局参考，不是新功能清单。下表每一列都必须能在现有代码里找到节点；新会话按这里重排，不要按效果图去编指标或复制手机页面。

| 屏 | 主列 primary 放这些现有节点 | 情境栏 rail 放这些现有节点 | 手机端保持 / 本轮不做 |
| --- | --- | --- | --- |
| 今日（`TodayPage`） | `day-context`、任务/固定项 `item-tabs`、`routine-fold` + `RoutineChecklist`、`TodayCard` 列表、抽取按钮、忙碌列表和 `BusyBlockForm`；页头、摘要、告警、错误、加载、空态与弹窗留页级 | 只放原来由 `view === 'timeline'` 渲染的 `DayTimeline`，props 不变，外层 `aside.today-rail` | 手机保留「列表 / 时间线」的 `view-switch` 与 localStorage `today-view`；桌面隐藏切换、同时显示两列。不做效果图里独立的顶部固定项卡或另加说明块 |
| 日程（`SchedulePage`） | 页头、说明、`DateStrip`、错误、现有加/改忙碌表单、`DayTimeline` 卡、activeBlocks 卡、endedBlocks 折叠 | 把原来在页面尾部的「接下来 7 天」`h3.section-title`、空态和 `card-list` 原样放入 rail | 手机保持原 DOM 顺序：日期条 → 表单 → 时间线 → 忙碌卡 → 接下来 7 天。不把表单搬进右栏；不重画时间线 |
| 任务库（`PoolPage`） | 全部页头、说明、滞留/冷冻提示、搜索、最近搜索、标签栏、筛选与扫库、添加表单、错误、空态；最后只给 `matched.map(...)` 的任务卡加 `pool-grid` | 无 rail；桌面靠侧栏和网格 | 手机仍是原来的单列列表。不改筛选、排序、扫库逻辑；不做新筛选样式 |
| 固定项（`RoutinesPage`） | 现有搜索、添加按钮与创建表单、错误、空态、`visibleRoutines.map(...)` 卡片（包进 `routine-grid`）和所有确认弹窗 | 无 rail | 手机保持旧排版。**不做**设计板的「本周打卡矩阵」「跳过提醒」独立侧栏：当前无按周逐日打卡数据。卡片里的展开设置仍按旧逻辑 |
| 统计复盘（`StatsPage`） | 页头、说明、`RANGES` chips、`item-tabs`；`tab === 'stats'` 的「每周完成量」图卡与无数据空态 | 只在 `tab === 'stats'` 时放现有 `health` 的库健康卡 | `tab === 'today'` 的今天打卡列表不变；手机仍依次图表 → 库健康。**不做** KPI 三卡、完成率环、柱图美化或新口径 |
| 设置（`SettingsPage`） | 现有 `chips.item-tabs` 做 188px 二级导航；四个现有页签表单一律放 `.settings-body`，最大 780px | 无额外 rail；是左右两栏而非主区 + 情境栏 | 手机保持页签横排与原有表单顺序；所有 value/onChange/保存调用不变。**不做**「今天会这样运行」「其他分组」这类设计稿说明卡 |
| 运维（`AdminPage`） | 只加 `page-admin` 限宽 860；内容、请求和「← 返回设置」都不动 | 无 rail，侧栏没有独立运维入口 | 手机不改；运维仍由设置进入 |

**现有数据来源对照（不要新增查询）：** Today 用 `fetchTodayPage` / `useContainer().today` 与 `dayContext`；Schedule 用现有 `contexts`、`upcomingRows`、`blocks`；Pool 用现有 `tasks`、`visible`、`matched`；Routines 用现有 `routines` / `visibleRoutines` / `skips`；Stats 用 `container.stats.weeklyCompletion`、`poolHealth`、`completedRoutines`；Settings 全部是现有 `settings`。设计稿中今天完成率等数字无法从这些状态直接得到，不要自行相加造口径。

### 位置约定：行号会漂

本计划提到的 `global.css` 1424 / 1435 行只代表 2026-12-20 写计划时的快照。实现开始后以选择器和原文锚点为准，例如 `grep -n "page > .btn" apps/web/src/styles/global.css`；不要照行号盲改。发任务给子代理时把本段和对应 Task 一起给，不要只丢一行编号。

## 默认口径（断点待用户确认，见上）

| 窗口宽度（CSS px） | 模式 | 外壳 | 页面 |
| --- | --- | --- | --- |
| `< 1024` | 手机端 | 保持现有 600px 居中纸面、顶部栏、底部胶囊导航、悬浮快加 | 完全保持现有单列排版。1024 以下不做任何样式改动 |
| `1024–1279` | 紧凑桌面端 | 72px 图标侧栏；隐藏底部导航和页头；主区左右留白 32px | 有情境栏的页面把它排到主列下方；任务库两列卡片 |
| `≥ 1280` | 宽桌面端 | 216px 侧栏；主区左右留白 40px；内容最大 1144px | 主列 + 24px 间距 + 336px 情境栏；任务库三列卡片，列距 20、行距 16 |

1440×900 是设计基准。内容宽 1144 = 1440 − 216 − 40×2；宽屏再大也不拉破内容宽度，`page` 在主区居中。断点用 `min-width` 而不是 JavaScript 的 `window.innerWidth` 判断；浏览器缩放、横竖屏和拖动窗口都会自然触发同一套规则。选择 1024 / 1280 是宽度规则：例如 iPad 横屏 1024 会得到紧凑桌面端，手机横屏 844 仍是手机端；不按 UA 或触控能力开例外。

## 本轮不做什么（默认范围，待用户确认）

- 不做手动「手机版 / 桌面版」开关，不存偏好，不加路由或查询参数。
- 不做 UA、设备型号、触屏能力判断。
- 不新增接口、领域规则或数据口径，也不复制第二个 `TodayPage` 供桌面用。
- 桌面稿中的周打卡矩阵、完成率、库健康指标的并置、「今天打过的卡」并入右栏等属于新增内容模块或口径调整。当前 `StatsPage` 只有周完成数，`RoutinesPage` 没有按周逐日打卡数据；这些另立需求，不在这次窗口适配里硬编数字。
- 不用设计稿中的示意数字替换真实数据；所有数字仍从现有 state、service 返回值和现有计算得到。
- 不改现有手机端间距、字号和控件高度。唯一允许的共享改动是桌面专属的新 DOM，它必须在 `<1024` 下不占空间。

## 全局约束

- 所有新增断点规则放在 `apps/web/src/styles/desktop.css`，只包在 `@media (min-width: 1024px)` 或 `@media (min-width: 1280px)` 里；媒体查询之外只允许桌面专属节点的隐藏规则（`display: none`）与布局用的自定义属性。
- 颜色、圆角、字体只引用现有 `global.css` 的变量；不修改 `:root` 原有 token，不改 `designTokens.test.ts` 已锁定的值。
- 页面状态只有一份：切换宽度不改变 `App` 的 `tab`、`mounted`，不重建 `TodayPage`，不重新请求数据。**不要用 `useWindowWidth` 条件包裹页面或整棵子树。**
- 打开中的表单、输入框、滚动的页面在切换宽度后保持原状态；已经展开的 `details` 也保持展开。
- 手机端和桌面端的导航同一时刻只显示一份；隐藏那套必须是真的 `display: none`，不能只靠视觉移出屏幕。可见导航使用 `aria-current="page"`，图标按钮有文本或 `aria-label`。
- 每个桌面侧栏入口都对应一个现有动作。设计稿只有「说一句」，但手机上的悬浮「+」不能因为桌面隐藏而消失：侧栏再提供「记一条」，打开同一个 `QuickAddSheet`。
- 新组件的根节点一律 `min-width: 0`；网格子项不设定死宽，避免长标题撑出横向滚动。
- 每个任务结束都要跑该任务列出的测试，`npm run typecheck` 通过；能影响布局的提交再跑 `npm run build`。

## 文件清单

**新建**

| 文件 | 职责 |
| --- | --- |
| `apps/web/src/app/tabs.ts` | 主导航的 `TabKey`、`PRIMARY_TABS` 一类数据，手机和桌面共用 |
| `apps/web/src/components/DesktopSidebar.tsx` | 桌面侧栏：导航、`aria-current`、说一句、记一条 |
| `apps/web/src/components/PageColumns.tsx` | 给页面提供 `primary` / `rail` 两槽的排版容器，不含业务状态 |
| `apps/web/src/styles/desktop.css` | 断点、桌面外壳和页面布局；在 `global.css` 后导入 |
| `apps/web/test/desktopSidebar.test.ts` | 侧栏静态渲染契约：标签、当前页、两个入口 |
| `apps/web/test/responsiveCss.test.ts` | 断点存在、桌面 CSS 在全局 CSS 之后导入的守卫 |

**修改**

| 文件 | 改动 |
| --- | --- |
| `apps/web/src/components/AppShell.tsx` | 去掉本地 TABS 定义；插入 `DesktopSidebar`；手机原结构不动 |
| `apps/web/src/components/TabIcons.tsx` | `TabKey` 改为从 `app/tabs.ts` 引用 |
| `apps/web/src/App.tsx` | 只跟着类型导入迁移；不改页签挂载与回刷逻辑 |
| `apps/web/src/main.tsx` | `global.css` 后追加 `desktop.css` |
| `apps/web/src/pages/TodayPage.tsx` | 拆出 `today-primary` / `today-rail`，把列表与时间线同时挂载 |
| `apps/web/src/pages/SchedulePage.tsx` | 用 `PageColumns` 把「接下来 7 天」放右栏，其余内容进主列 |
| `apps/web/src/pages/PoolPage.tsx` | 任务卡片外包 `pool-grid`，其他块不动 |
| `apps/web/src/pages/RoutinesPage.tsx` | 固定项卡片外包 `routine-grid` |
| `apps/web/src/pages/StatsPage.tsx` | 统计页签的图表进主列、库健康进右栏；不计算新指标 |
| `apps/web/src/pages/SettingsPage.tsx` | 页签与表单拆成可并排的两块 |
| `apps/web/src/pages/AdminPage.tsx` | 加 `page-admin`，桌面下限制阅读宽度 |
| `docs/desktop-redesign/README.md` | 实施完成后，把「断点」写成实际规则并补上未做的数据模块 |

---

### Task 0: 交接确认、测试基线与可复现的验收环境

**Files:**
- Read: 本计划顶部「交接快照」、`docs/desktop-redesign/README.md`
- 不改产品代码；临时数据放 `/tmp`，不进 Git

**Interfaces:**
- Produces: 用户对剩余三项确认；已提交的文档基线；独立的临时数据库 + 一个干净的浏览器上下文，供所有后续任务和最终验收共用。

- [ ] **Step 1: 先确认范围，再开始改样式**

只问尚未确认的三项，一次说清：① 断点按 1024 / 1280；② 本轮只做现有功能的响应式重排，不新增周打卡矩阵、完成率等数据模块；③ 桌面端沿用现有控件字号，不按设计板把标题改成 44px、正文改成 14px。用户已确认的 A 方案、六屏和「按窗口大小切换」不要重问。得到回答后，把日期和结论补到顶部「谁确认了什么」表里；若用户要完整视觉还原或有其他范围变化，停在这里改计划，不要按现计划开写。

- [ ] **Step 2: 记录基线、提交文档、开工作分支**

2026-12-20 11:53 CST 写计划时实测：当前分支是 `main`；`git status --short` 显示 `M README.md`、`M docs/redesign/README.md`、`?? docs/desktop-redesign/`、`?? docs/superpowers/plans/2026-12-20-responsive-desktop.md`。8787 / 5173 当时都没有服务监听。本轮三命令基线：

```text
npm test       → Test Files 96 passed (96); Tests 765 passed | 1 skipped (766); 3.48s
npm run typecheck → 通过（domain / server / web 三段）
npm run build  → 通过（web：214 modules，dist 正常生成）
```

`README.md` 里的「719 项」是旧数，不是当前基线；唯一 skipped 是未配置 key 的 DeepSeek 真实调用。开工前先把文档提交成干净基线，再开分支，避免实现 diff 夹着设计稿：

```bash
git diff --check
git add README.md docs/redesign/README.md docs/desktop-redesign \
  docs/superpowers/plans/2026-12-20-responsive-desktop.md
git commit -m "docs(design): 补齐桌面端设计与响应式改造计划"
git switch -c feat/responsive-desktop
npm test && npm run typecheck && npm run build
```

若新会话开始前工作区又出现别的改动，先看 `git status` 并停下确认，不要一把 `git add .`。若用 worktree 隔离，在新 worktree 里从同一基线提交开分支；后续文件清单和命令都在同一工作区执行。

- [ ] **Step 3: 起一份不碰用户数据的临时库，并造齐六屏需要的状态**

**不要对 `/Users/papudding/elastic-reminder/.data` 做写操作或导入。** 拷贝到 `/tmp`，用环境变量把 server 的 DB 和数据目录都指过去；同一条 shell 里保留 `QA_DIR`：

```bash
QA_DIR="$(mktemp -d "${TMPDIR:-/tmp}/elastic-reminder-qa.XXXXXX")"
cp -R .data/. "$QA_DIR/"
ELASTIC_REMINDER_DATA_DIR="$QA_DIR" \
ELASTIC_REMINDER_DB="$QA_DIR/elastic-reminder.db" \
  npm run dev
```

另开终端确认：`curl -s http://127.0.0.1:8787/api/health` 和 `http://127.0.0.1:5173` 都要通。这个副本实测只有 5 条任务（3 条在库弹性、1 条今日弹性、1 条在库固定项）、2 条今日条目（1 条固定项）、1 段忙碌，**不足以验证** 1280 的三列任务卡或统计图；要用于验收，至少补到：

| 要看的布局 | 临时库里应有 |
| --- | --- |
| 任务库三列 / 两列 | ≥9 条在库弹性任务（三列至少 3 行），含长短标题、不同标签；至少有一条子任务进度和一条滞留任务 |
| 今日双栏 | ≥2 条今日任务 + 1 条今日固定项；1 段以上忙碌时段 |
| 固定项两列 | ≥3 个生效固定项 |
| 日程时间线/右栏 | 当天 ≥3 段忙碌（含备注或全天项），近 7 天有 2 条以上安排 |
| 统计图 | 近 4 周有 1 条以上非零完成记录，最好 4 周都有柱；库健康有在库数 |
| 设置 / 运维 | 不需要造数据；运维只需能打开页面 |

用页面现有的「记一条 / 为今日抽取 / 添加固定项 / 加一段」和现有 API 造数；历史完成记录可以按 `packages/domain/src/services/exportService.ts` 的 `ExportBundle` 形状造 JSON 后走现有 `POST /api/import`，不要直接改 SQLite 表。日期一律按**执行当天**（`TodayPage` 用 `localDate()`），不要试图把系统日起伪造成设计稿的 2026-12-18；验收记录只写实际日期和实际展示内容。某个状态暂时造不出来，就在验收记录里写「未验」，不能把只检查了空态当作验证过布局。

- [ ] **Step 4: 给手机端留一份改前视觉基线**

先用 `ego-browser` skill（按该 skill 的操作规则），用本机 Chrome 开一个**全新的无痕上下文**访问 `http://127.0.0.1:5173`，不要在用户已有浏览器配置里清 localStorage。这个仓库没有装 Playwright 测试依赖，也不是浏览器测试项目，别把 `responsiveCss.test.ts` 的字符串断言当作视觉验收。

改任何代码前，在 390×844、设备像素比 2 截图并存 `/tmp/elastic-reminder-responsive-baseline/`：`today-390.png`、`pool-390.png`、`settings-390.png`。改完后对同屏同视口截图对比，确认 `<1024` 的手机版没有因新增包裹层产生间距、截图顺序或工具栏变化。浏览器控制工具不可用时，停下来向用户说明未能做真实视口验收并请用户打开浏览器；不要只跑类型检查就宣布通过。

---

### Task 1: 共享导航元数据与桌面外壳

**Files:**
- Create: `apps/web/src/app/tabs.ts`
- Create: `apps/web/src/components/DesktopSidebar.tsx`
- Create: `apps/web/src/styles/desktop.css`
- Create: `apps/web/test/desktopSidebar.test.ts`
- Create: `apps/web/test/responsiveCss.test.ts`
- Modify: `apps/web/src/components/AppShell.tsx`
- Modify: `apps/web/src/components/TabIcons.tsx`
- Modify: `apps/web/src/main.tsx`

**Interfaces:**
- Consumes: existing `TAB_ICONS`, `activeTab` and `onSelect` from `AppShell`, and the existing `quickAddOpen` / `chatOpen` state setters in `AppShell`.
- Produces: `PRIMARY_TABS: { key: PrimaryTabKey; label: string }[]`, `DesktopSidebar(props)` with `activeTab`, `onSelect(tab)`, `onChat()`, `onQuickAdd()`.

- [ ] **Step 1: 写侧栏的静态渲染测试**

新建 `apps/web/test/desktopSidebar.test.ts`：

```ts
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DesktopSidebar } from '../src/components/DesktopSidebar';
import { PRIMARY_TABS } from '../src/app/tabs';

function render(activeTab: 'today' | 'schedule' = 'today'): string {
  return renderToStaticMarkup(
    createElement(DesktopSidebar, {
      activeTab,
      onSelect: () => {},
      onChat: () => {},
      onQuickAdd: () => {},
    }),
  );
}

describe('桌面侧栏', () => {
  it('六个主导航都有文字，且只标记一个当前页', () => {
    const html = render();
    expect(PRIMARY_TABS).toHaveLength(6);
    for (const tab of PRIMARY_TABS) expect(html).toContain(tab.label);
    expect(html.match(/aria-current="page"/g) ?? []).toHaveLength(1);
    expect(html).toContain('aria-current="page"');
  });

  it('有说一句与记一条两个入口', () => {
    const html = render('schedule');
    expect(html).toContain('说一句');
    expect(html).toContain('记一条');
  });
});
```

- [ ] **Step 2: 先跑一次，确认因组件不存在而失败**

```bash
TZ=Asia/Shanghai DOCKER_SOCKET=/nonexistent npx vitest run apps/web/test/desktopSidebar.test.ts
```

预期：Cannot find module `../src/components/DesktopSidebar`。

- [ ] **Step 3: 抽出导航数据并实现侧栏**

`apps/web/src/app/tabs.ts` 只放元数据，不再放别的：

```ts
export type TabKey = 'today' | 'pool' | 'schedule' | 'routines' | 'stats' | 'settings' | 'admin';
export type PrimaryTabKey = Exclude<TabKey, 'admin'>;

export const PRIMARY_TABS: { key: PrimaryTabKey; label: string }[] = [
  { key: 'today', label: '今日' },
  { key: 'pool', label: '任务库' },
  { key: 'schedule', label: '日程' },
  { key: 'routines', label: '固定项' },
  { key: 'stats', label: '统计' },
  { key: 'settings', label: '设置' },
];
```

`apps/web/src/components/DesktopSidebar.tsx` 使用 `PRIMARY_TABS` 与 `TAB_ICONS`。结构如下，每个按钮都要 `aria-label={tab.label}`（紧凑模式会隐藏 `.sidebar-label`，不能让按钮因此失去可访问名称），当前页加 `aria-current="page"`：

```tsx
export interface DesktopSidebarProps {
  activeTab: TabKey;
  onSelect: (tab: PrimaryTabKey) => void;
  onChat: () => void;
  onQuickAdd: () => void;
}

export function DesktopSidebar({ activeTab, onSelect, onChat, onQuickAdd }: DesktopSidebarProps) {
  return (
    <aside className="app-sidebar">
      <div className="sidebar-brand">
        <span className="sidebar-mark" aria-hidden="true" />
        <span className="sidebar-brand-text">弹性任务清单</span>
      </div>
      <nav className="sidebar-nav" aria-label="主导航">
        {PRIMARY_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className="sidebar-item"
            aria-label={tab.label}
            aria-current={tab.key === activeTab ? 'page' : undefined}
            onClick={() => onSelect(tab.key)}
          >
            <span className="sidebar-icon">{TAB_ICONS[tab.key]}</span>
            <span className="sidebar-label">{tab.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <button type="button" className="sidebar-chat" aria-label="说一句" title="说一句" onClick={onChat}>说一句</button>
        <button type="button" className="sidebar-quick-add" aria-label="记一条" title="记一条" onClick={onQuickAdd}>记一条</button>
      </div>
    </aside>
  );
}
```

不要给 `DesktopSidebar` 增加数据请求或状态；它只发事件。`AppShell` 保留现有的 `quickAddOpen`、`chatOpen` 和两张 Sheet，在根节点里加：

```tsx
<div className="app-shell">
  <DesktopSidebar
    activeTab={activeTab}
    onSelect={onSelect}
    onChat={() => setChatOpen(true)}
    onQuickAdd={() => setQuickAddOpen(true)}
  />
  {/* existing app-header, app-main, DraggableFab, ChatSheet, app-tabs, QuickAddSheet 不动 */}
</div>
```

`AppShell` 不再定义 `TABS`、`TabKey`；用 `export type { TabKey } from '../app/tabs'` 保住现有导入。`TabIcons.tsx` 的 `type TabKey` 改从 `../app/tabs` 取。手机端 `.app-tabs` 也改为遍历 `PRIMARY_TABS`，不要留着两份 tab 数据。

- [ ] **Step 4: 写桌面断点地基和外壳 CSS**

在 `apps/web/src/styles/desktop.css` 写入以下基础结构，随后 `main.tsx` 在 `import './styles/global.css';` 之后加 `import './styles/desktop.css';`：

```css
:root {
  --desktop-sidebar-compact: 72px;
  --desktop-sidebar: 216px;
  --desktop-content: 1144px;
  --desktop-rail: 336px;
}

/* 手机端保持原样；桌面侧栏不占位置 */
.app-sidebar { display: none; }

@media (min-width: 1024px) {
  .app-shell {
    max-width: none; margin: 0; padding-bottom: 0; padding-left: var(--desktop-sidebar-compact);
    border: 0; box-shadow: none;
  }
  .app-sidebar {
    position: fixed; inset: 0 auto 0 0; z-index: 4; display: flex;
    flex-direction: column; width: var(--desktop-sidebar-compact);
    padding: 22px 12px; background: var(--desk); border-right: 1px solid var(--line-strong);
  }
  .app-sidebar .sidebar-label, .app-sidebar .sidebar-brand-text { display: none; }
  .app-header, .app-tabs, .fab { display: none; }
  .app-main { padding: 32px 32px 48px; }
  .page { width: 100%; max-width: var(--desktop-content); margin-inline: auto; }
  .page-columns { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
  .page-primary, .page-rail { min-width: 0; }
}

@media (min-width: 1280px) {
  .app-shell { padding-left: var(--desktop-sidebar); }
  .app-sidebar { width: var(--desktop-sidebar); align-items: stretch; }
  .app-sidebar .sidebar-label { display: inline; }
  .app-sidebar .sidebar-brand-text { display: inline; }
  .app-main { padding: 32px 40px 48px; }
  .page-columns { grid-template-columns: minmax(0, 1fr) var(--desktop-rail); align-items: start; }
  .page-rail { position: sticky; top: 24px; }
}
```

同时把侧栏补成能看的样式：`.sidebar-nav` 纵向排列，`.sidebar-item` 44px 高、8px 圆角；`[aria-current="page"]` 用 `var(--accent-soft)` 底和 `var(--accent)` 字；`.sidebar-foot` 用 `margin-top: auto`。宽屏时 `.sidebar-brand`、`.sidebar-item` 横向排图标和 14px 文字；紧凑时导航项只剩图标。底部两个文字按钮**不要套用会被隐藏的 `.sidebar-label`**：72px 侧栏内宽扣除 12px 两边留白只有 48px，给 `.sidebar-chat` / `.sidebar-quick-add` 设 `padding-inline: 0`、12px 字号、宽度撑满，三字文本能放下；另加 `aria-label` 和 `title`，因为紧凑时只有文字可认。宽屏可升回 14px。`sidebar-chat` 用深墨主按钮、`sidebar-quick-add` 用描边次按钮。字号不低于 12px，不能出现新的颜色字面值。所有规则要么在 `1024` 里，要么在 `1280` 里。

**注意层叠顺序**：`global.css` 的 `@media (min-width: 640px)` 会给 `.app-shell` 加边线，现存 `@media (max-width: 480px)` 仍只在手机命中。`desktop.css` 必须最后导入，且不要把桌面规则写回 `global.css`。在媒体查询之外不要给 `.page-columns` 等新增包裹加任何非 `display: block` 的布局；手机端必须保持原样。

- [ ] **Step 5: 写断点契约测试并让它通过**

新建 `apps/web/test/responsiveCss.test.ts`：

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/desktop.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');

describe('桌面响应式规则', () => {
  it('桌面样式在全局样式之后导入', () => {
    expect(main.indexOf("styles/desktop.css")).toBeGreaterThan(main.indexOf("styles/global.css"));
  });

  it('有两个确定的宽度断点', () => {
    expect(css).toContain('@media (min-width: 1024px)');
    expect(css).toContain('@media (min-width: 1280px)');
  });

  it('桌面壳隐藏手机导航且保留侧栏基础规则', () => {
    expect(css).toMatch(/\.app-sidebar\s*\{\s*display:\s*none/);
  });
});
```

这只是防回退的契约，不代替真实视口检查。运行：

```bash
TZ=Asia/Shanghai DOCKER_SOCKET=/nonexistent npx vitest run apps/web/test/desktopSidebar.test.ts apps/web/test/responsiveCss.test.ts
npm run typecheck
npm run build
```

预期：2 个新测试文件全过，typecheck 与 build 通过。

- [ ] **Step 6: 手工看外壳的两个宽度并提交**

启动 `npm run dev`，在 390×844、1024×768、1440×900 各看一次：390 与改前相同（底部导航在、无侧栏）；1024 出现 72 图标侧栏且底部导航消失；1440 是 216 侧栏。点侧栏六项确认选中态跟着换；点「说一句」出原 ChatSheet，点「记一条」出原 QuickAddSheet。此时页面正文还是单列，这是本任务的正常中间态。

```bash
git add apps/web/src/app/tabs.ts apps/web/src/components/DesktopSidebar.tsx \
  apps/web/src/components/AppShell.tsx apps/web/src/components/TabIcons.tsx \
  apps/web/src/main.tsx apps/web/src/styles/desktop.css \
  apps/web/test/desktopSidebar.test.ts apps/web/test/responsiveCss.test.ts
git commit -m "feat(web): 按窗口宽度显示桌面侧栏外壳"
```

---

### Task 2: 今日页改为「任务主列 + 当天时间线」

**Files:**
- Modify: `apps/web/src/pages/TodayPage.tsx`
- Modify: `apps/web/src/styles/desktop.css`

**Interfaces:**
- Consumes: today page 现有的 `view`, `setView`, `items`, `timelineEntries`, `scheduleBusy`, `now` 及现有 `setEntrySlot` / `setView` 回调；`DayTimeline` 的 props 不变。
- Produces: `.page-today[data-view="list" | "timeline"]` DOM 契约；`.today-layout` 内的 `.today-primary`、`.today-rail`。其他页面不依赖此结构。

- [ ] **Step 1: 落 DOM 结构，业务状态不动**

把 `<section>` 改成 `<section className="page page-today" data-view={view}>`。保留页头、摘要、提醒、错误面板、加载态、空态和弹窗的位置；把主要内容包到两个槽里：

```tsx
<div className="today-layout">
  <div className="today-primary">
    {/* 原来的任务/固定项 chips、固定项清单、TodayCard 列表、抽一条、
        忙碌时段与 BusyBlockForm；删除这些块上的 view === 'list' 守卫 */}
  </div>
  <aside className="today-rail" aria-label="今日时间线">
    {items.length > 0 && (
      <DayTimeline
        entries={timelineEntries}
        busy={scheduleBusy}
        now={now}
        onMoveEntry={(entryId, start, end) =>
          void run(() => container.today.setEntrySlot(date, entryId, { start, end }))
        }
        onSelect={(entryId) => {
          const picked = items.find((item) => item.entry.id === entryId);
          switchItemTab(picked?.task.kind === 'routine' ? 'routine' : 'task');
          setView('list');
          saveView('list');
          setHighlight(entryId);
        }}
      />
    )}
  </aside>
</div>
```

`view-switch` 仍留在 `today-layout` 之外，仅用于手机。原先 `view === 'timeline' && <DayTimeline ...>` 的渲染改为在 rail 里常驻；原先 `view === 'list'` 才渲染的 chips / 卡片 / `drawButton` 移进 `today-primary` 后去掉那层 view 守卫。**不要修改** `onSelect`、`setEntrySlot`、`setHighlight` 或移动端 `saveView` 的行为，也不要复制 `DayTimeline` 两份。点击时间线时仍会切回手机列表并高亮目标项；桌面因为两列同时显示，效果是高亮而不收起右栏。

如 `today-primary` 内包含 `.page > .btn` 依赖的按钮，别用直系子选择器迁移；`global.css` 目前只有 `.page > .search-input` 与 `.page > .btn` 两处直系规则（约 1424 / 1435 行），新增包裹后要逐条确认没有样式丢失。

- [ ] **Step 2: 用 CSS 做两种显示模式**

加到 `desktop.css`，注意基础状态只影响新增的 `.today-rail`，原手机 `<1024` 的列表视图不变：

```css
.page-today .today-rail { display: none; }
.page-today[data-view="timeline"] .today-primary { display: none; }
.page-today[data-view="timeline"] .today-rail { display: block; }

@media (min-width: 1024px) {
  .page-today .view-switch { display: none; }
  .page-today .today-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
  .page-today .today-primary,
  .page-today .today-rail { display: block; }
}
@media (min-width: 1280px) {
  .page-today .today-layout {
    grid-template-columns: minmax(0, 1fr) var(--desktop-rail);
    align-items: start;
  }
  .page-today .today-rail { position: sticky; top: 24px; }
}
```

上面的通用 `[data-view]` 覆盖规则必须写在 `@media` 里，否则桌面选「时间线」时会隐藏主列。时间线放进 336px 栏会挤，确认 `.timeline-wrap` 的左右空间；只做必要的桌面内边距，不能改 `DayTimeline` 的数据逻辑。

- [ ] **Step 3: 逐状态核对今日页**

用现有测试保证业务函数没被改坏，再手工过以下状态：

```bash
TZ=Asia/Shanghai DOCKER_SOCKET=/nonexistent npx vitest run apps/web/test/timeline.test.ts apps/web/test/quickSwap.test.ts apps/web/test/conflicts.test.ts
npm run typecheck
```

手工验收：
1. 390px，列表：仍见列表切换，不出现 rail。
2. 390px，切到时间线：仍只看到原来的时间线，不出现主列标题。
3. 1024px：不出现「列表 / 时间线」切换；任务在上前，时间线在下面；页头与空态正常。
4. 1280 / 1440px：左边任务，右边当天时间线；调整时段和完成操作仍能改变左列与右栏。
5. 390px 时存过 `elastic-reminder.today-view=timeline`，拖宽到 1280 仍两列都有；拖回 390 仍回到时间线视图。刷新后 `view` 值不变。
6. 有一个条目都没有、加载失败、进度未满确认、换一条和收工确认这些状态：弹窗在 1440 居中且能关闭，不被侧栏盖住。

- [ ] **Step 4: 提交**

```bash
git add apps/web/src/pages/TodayPage.tsx apps/web/src/styles/desktop.css
git commit -m "feat(web): 今日页按宽度切换单列与双栏时间线"
```

---

### Task 3: 日程与任务库的并排布局

**Files:**
- Create: `apps/web/src/components/PageColumns.tsx`
- Modify: `apps/web/src/pages/SchedulePage.tsx`
- Modify: `apps/web/src/pages/PoolPage.tsx`
- Modify: `apps/web/src/styles/desktop.css`

**Interfaces:**
- Consumes: existing schedule content and upcoming data; existing fact that `matched` is the array of `PoolTaskCard`.
- Produces: `PageColumns({ primary, rail, railLabel })`; `.page-schedule` / `.page-pool` / `.pool-grid` class hooks。

- [ ] **Step 1: 加不含业务状态的排版容器**

`apps/web/src/components/PageColumns.tsx`：

```tsx
import type { ReactNode } from 'react';

interface PageColumnsProps {
  primary: ReactNode;
  rail: ReactNode;
  railLabel?: string;
}

export function PageColumns({ primary, rail, railLabel }: PageColumnsProps) {
  return (
    <div className="page-columns">
      <div className="page-primary">{primary}</div>
      <aside className="page-rail" aria-label={railLabel}>{rail}</aside>
    </div>
  );
}
```

它在手机端就是普通块级容器（DOM 顺序不变），在宽桌面端由 Task 1 的 `.page-columns` 排成两栏。不要在 `PageColumns` 里读 state、请求或决定断点。

- [ ] **Step 2: 日程页把「接下来 7 天」放右栏**

`SchedulePage.tsx` 的 `<section>` 加 `page-schedule`。保留页头、说明、`DateStrip`、错误、编辑表单、`DayTimeline`、当天忙碌卡与 ended 折叠、所有弹窗；将这些主体内容作为 `primary`，把原本位于 `endedBlocks` 之后的 `h3.section-title`「接下来 7 天」及其空态/`card-list` 整段放进 `rail`。把 range 包成单一 `PageColumns`，不要将 `ConfirmDialog` 放进 `primary`，也别复制 `upcoming` 的循环：

```tsx
<PageColumns
  railLabel="接下来 7 天"
  primary={<>{/* DateStrip、表单、当天时间线、忙碌卡、endedBlocks */}</>}
  rail={<>
    <h3 className="section-title">接下来 {UPCOMING_DAYS} 天</h3>
    {/* 现有 upcoming.length 的两段分支，原样搬进这里 */}
  </>}
/>
```

手机 DOM 的顺序仍是「DateStrip → 表单 → 时间线 → 忙碌卡 → 接下来 7 天」，与改前一致。宽桌面右栏使用 Task 1 的 sticky 与 336px 宽；紧凑桌面 rail 自动落到主列下。若 `DateStrip` 在 336 内挤压，**不要**把它塞进 rail，留在 primary。

- [ ] **Step 3: 任务库只把结果集改成网格**

`PoolPage.tsx` 的 section 加 `page-pool`，把 `matched.map(...)` 的结果集外包一层 `<div className="pool-grid">`，每个 `PoolTaskCard` 的原 props 与 `key` 一律不动。空态、表单、提示条、筛选条与按钮都保持在网格之外。桌面 CSS：

```css
@media (min-width: 1024px) {
  .pool-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px 20px;
    align-items: start;
  }
  .pool-grid > * { min-width: 0; margin: 0; }
}
@media (min-width: 1280px) {
  .pool-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
```

`PoolTaskCard` 自己能展开编辑，长短不一；用 `align-items: start` 不要用 `stretch`。若卡片的旧 `margin: 12px 0` 在网格里造成双倍间距，把清 margin 的规则限定在 `.pool-grid > .card` 内，不改手机下的 `.card`。不要按行硬编码卡片位置。

- [ ] **Step 4: 测并检查中间宽度**

```bash
TZ=Asia/Shanghai DOCKER_SOCKET=/nonexistent npx vitest run apps/web/test/ended.test.ts apps/web/test/poolFilter.test.ts apps/web/test/tags.test.ts
npm run typecheck
npm run build
```

手工：
- 390 / 768：日程顺序、任务库单列与改前一致；新增包裹层不产生额外上下边距。
- 1024：日程右栏到主列下方；任务库两列，卡片等宽，无横向溢出。
- 1280 / 1440：日程右栏与时间线同屏；任务库三列。展开一张池卡、打开新增表单、清空筛选产生空态时都不破网格。
- 点击 upcoming 的某一天仍切日期；加忙碌时段后右栏、主列与时间线都按原逻辑更新。

```bash
git add apps/web/src/components/PageColumns.tsx apps/web/src/pages/SchedulePage.tsx \
  apps/web/src/pages/PoolPage.tsx apps/web/src/styles/desktop.css
git commit -m "feat(web): 桌面端并排日程与任务库"
```

---

### Task 4: 固定项与统计的现有内容重排

**Files:**
- Modify: `apps/web/src/pages/RoutinesPage.tsx`
- Modify: `apps/web/src/pages/StatsPage.tsx`
- Modify: `apps/web/src/styles/desktop.css`

**Interfaces:**
- Consumes: existing `visibleRoutines.map(...)` in Routines; existing `weeks`, `health`, `tab`, `range` states in Stats; Task 3 `PageColumns`.
- Produces: `.page-routines .routine-grid`, `.page-stats` with the stats-tab chart in primary and health card in rail。

- [ ] **Step 1: 固定项用两列现有卡片**

给 section 加 `page-routines`。搜索框、添加按钮/创建表单、错误、空态仍按原位置；给 `visibleRoutines.map(...)` 整体包 `<div className="routine-grid">`。每张卡片的展开设置、降级、删除逻辑不动。CSS：

```css
@media (min-width: 1024px) {
  .routine-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px 16px;
    align-items: start;
  }
  .routine-grid > * { min-width: 0; margin: 0; }
}
```

这里只分发现有卡片，**不添加**设计稿的「本周打卡矩阵」「跳过提醒」侧栏；它们没有现成数据源。宽屏列表仍是两列，不再额外拉成一行长条的阅读宽度。`routine-setup` 表单仍保持单栏，别把它放进 grid。

- [ ] **Step 2: 统计页把图放主列、库健康放右栏**

给 section 加 `page-stats`。只改 `tab === 'stats'` 分支：把「每周完成量」卡与空态作为 `primary`，把现有 `health !== null` 的库健康卡作为 `rail`，用 Task 3 的 `PageColumns`。`tab === 'today'` 的打卡列表保持原样；`RANGES` 的 chips 与 `item-tabs` 保持在容器外，不改按钮标签和当前状态。用现有 `barHeight`、`health.totalCount`、`health.staleRatio`，不引入完成率或新的计算。

```tsx
{tab === 'stats' && (
  <PageColumns
    railLabel="库健康度"
    primary={<>
      {weeks.length > 0 ? (
        <article className="card chart-card">{/* 原每周完成量卡 */}</article>
      ) : <div className="empty-state">这段时间还没有记录</div>}
    </>}
    rail={health === null ? null : (
      <article className="card">{/* 原库健康度卡，保留原字段与扫库入口 */}</article>
    )}
  />
)}
```

手机端因为 `.page-columns` 是普通块，顺序仍是图表再到库健康度；宽桌面并排，图表的 `chart-bars` 需要能用满主列、但 12 周标签不能挤掉。只加必要的 `.page-stats .chart-card` 桌面内边距；不改变 `barHeight` 或柱宽算法。

- [ ] **Step 3: 验证并提交**

```bash
TZ=Asia/Shanghai DOCKER_SOCKET=/nonexistent npx vitest run apps/web/test/barGeometry.test.ts apps/web/test/routineOrder.test.ts apps/web/test/routineVisibility.test.ts
npm run typecheck
npm run build
```

手工：359 / 390 下固定项卡片和统计图保持旧样；1024 下固定项两列、统计堆叠；1280 / 1440 下统计左右两栏且 4 / 8 / 12 周三档切换正常；展开某条固定项设置后只增该卡高度，不拉高同排卡；切「今天打过的卡」页签不破栅格。

```bash
git add apps/web/src/pages/RoutinesPage.tsx apps/web/src/pages/StatsPage.tsx apps/web/src/styles/desktop.css
git commit -m "feat(web): 桌面端固定项与统计适配"
```

---

### Task 5: 设置的分组侧排、运维阅读宽度与浮层

**Files:**
- Modify: `apps/web/src/pages/SettingsPage.tsx`
- Modify: `apps/web/src/pages/AdminPage.tsx`
- Modify: `apps/web/src/styles/desktop.css`

**Interfaces:**
- Consumes: existing `tab` state, item-tabs classes, settings tab fragments, Admin page content.
- Produces: `.page-settings .settings-layout`（nav + body）、`.page-admin`；所有浮层与 toast 的桌面定位。

- [ ] **Step 1: 设置页做「二级导航 + 正文」两列**

section 加 `page-settings`。把现有 `chips item-tabs` 包到 `.settings-nav`，把四个 `tab === ...` 的条件内容整体包到同一层 `.settings-body`，再外包 `.settings-layout`。不要改任何字段的受控 value、onChange 或保存调用。手机下这两层是普通 div，原有顺序和间距应相同；桌面上：

```css
@media (min-width: 1024px) {
  .settings-layout {
    display: grid; grid-template-columns: 188px minmax(0, 1fr);
    gap: 32px; align-items: start;
  }
  .settings-nav { position: sticky; top: 24px; }
  .settings-nav .item-tabs { flex-direction: column; align-items: stretch; }
  .settings-nav .item-tabs > * { justify-content: flex-start; }
  .settings-body { min-width: 0; max-width: 780px; }
}
```

实际的 chips 可能有自己的 `display:flex` 与间距；优先在 `.settings-nav .item-tabs` 下覆盖，不动 `.chips` 的全局规则。`AI 与运维` 的保存/测试/导入导出路径保持原样，别在这里做请求改写。

- [ ] **Step 2: 运维页、弹层、toast 做收尾**

`AdminPage.tsx` 的 `<section className="page">` 加 `page-admin`。桌面下 `.page-admin` 限宽到能读日志的宽度，例如 `max-width: 860px; margin-inline: 0;`，不居中成一张窄手机卡；日志区可照常铺满它的卡。

在 `desktop.css` 的 1024 媒体查询里加：

```css
.overlay { align-items: center; padding: 32px; }
.sheet { max-width: 560px; max-height: 86dvh; }
.toast { bottom: 24px; }
```

确认 `.dialog`、`.sheet`、`.chat-sheet`、`quick-add` 等浮层都用 `.overlay`；凡是自带 `align-items: flex-end` 的类必须在更后面覆盖。极窄桌面 1024×600 下弹层不高于 86dvh，内部仍能滚动。`@media (max-width: 480px)` 里的 16px 输入字号不能移到桌面，避免把大屏排版变歪。

还有两处不可漏：
- 桌面隐藏 `.fab` 后，侧栏 `.sidebar-quick-add` 必须仍能打开同一个 `QuickAddSheet`；在 Today / Pool 上测一次快速记一条并保存。
- toast 在桌面不要用手机底部 Tab 的 `112px` 偏移；用上面的 `bottom: 24px`。若视觉上被侧栏拉偏，在断点里给 `left` 加上当前侧栏宽度的一半，但不要把它改成右上角的新样式。

不要对 `DraggableFab` 的状态或 `localStorage` 位置做迁移。CSS 隐藏即可；缩回手机端时仍沿用之前保存的位置。

- [ ] **Step 3: 回归设置与浮层**

```bash
TZ=Asia/Shanghai DOCKER_SOCKET=/nonexistent npx vitest run apps/web/test/taskDraft.test.ts apps/web/test/dateLabel.test.ts apps/web/test/format.test.ts
npm run typecheck
npm run build
```

手工：390 下设置的四个页签横向，页面文字与输入框顺序与旧版一致；1024 / 1440 下分组在左，内容在右，滚动时只左侧 sticky；打开每个页签，改一个字段仍自动保存；点「运维」进入后仍能从返回设置回设置页；点说一句、记一条、今日完成、换一条、删固定项，确认弹层在桌面居中、能按 Esc / 取消关闭。检查 `document.documentElement.scrollWidth === window.innerWidth`。

```bash
git add apps/web/src/pages/SettingsPage.tsx apps/web/src/pages/AdminPage.tsx apps/web/src/styles/desktop.css
git commit -m "feat(web): 桌面设置布局与浮层定位"
```

---

### Task 6: 整页验收、文档与提交

**Files:**
- Modify: `docs/desktop-redesign/README.md`
- Create: `docs/desktop-redesign/responsive-qa.md`

**Interfaces:**
- Consumes: all previous tasks; existing dev server and API；Chrome DevTools 或任意浏览器开发者工具的响应式模式。
- Produces: 可复现的验收矩阵、已知限制记录。

- [ ] **Step 1: 跑全量验证**

```bash
npm run typecheck
npm test
npm run build
```

要求：与基线等量的原有测试全过；新增的 2 个测试文件全过；CI 的 `npm run typecheck`、`npm test`、`npm run build` 三步都能在本地等价复现。若失败，先修到通过再做手检，不能带着红测试提交。

- [ ] **Step 2: 做一次真实窗口矩阵验收并把结果写入文件**

继续用 Task 0 的临时库、服务和无痕浏览器上下文；不要另起一份指向用户 `.data` 的服务，也不要把日期改成 2026-12-18。每个宽度各看六页 + 运维 + 弹层，检查窗口确实按实际宽度变化：

| 宽度 × 高 | 预期外壳 | 必看页面 |
| --- | --- | --- |
| 390 × 844 | 手机：底部 Tab、页头、FAB；没有侧栏 | 六页全部；今日列表/时间线；弹层从底部出现 |
| 768 × 1024 | 手机模式，仍 600px 居中纸面 | 任务库、设置 |
| 1023 × 800 | 仍是手机，不能因临近断点漏出侧栏 | 今日 |
| 1024 × 768 | 紧凑桌面：72px 图标侧栏；无底部 Tab；双栏页的 rail 在下 | 六页；特别看任务库两列 |
| 1279 × 800 | 同紧凑桌面，留白仍 32px | 日程、任务库 |
| 1280 × 800 | 216px 侧栏；rail 回到右侧 | 六页；日程时间线、统计、设置 |
| 1440 × 900 | 与设计稿基准一致：内容 1144，主列 784，右栏 336 | 六屏总览逐项对 |
| 1920 × 1080 | 216 侧栏仍在；内容 1144 在主区居中，不被拉满 | 今日、统计 |

再检查：
1. 把窗口从 1279 拖到 1280 再退回，不刷新。当前 tab、Today 的 `view`、已输入的筛选词、打开中的设置输入、「加一段」表单、确认弹层都不丢；页面的卷动位置不跳回顶部。
2. 在 390 保存 Today 时间线视图，拖到 1440 成两栏，再缩回 390 仍是时间线视图。
3. 在 1440 聚焦侧栏「说一句」，缩放浏览器 200% 使 CSS 视口低于 1024 时，布局转手机模式；再恢复。不要在 JS 里监听 `resize` 做布局切换。
4. 每个宽度都测 `document.documentElement.scrollWidth <= window.innerWidth`；允许竖向滚动，不许横向滚动。
5. 在 1024 / 1440 分别键盘 Tab：侧栏顺序、按钮焦点环、关闭浮层后的焦点回归都能用；隐藏的那套导航不可被误读为焦点目标。
6. 深色系统偏好下沿用原有 tokens；新增样式不自写颜色。

每个宽度都在当前页的 DevTools Console 运行下面这段，把 `innerWidth`、`scrollWidth`、`sidebar`、`tabs` 记进验收表；截图存 `/tmp/elastic-reminder-responsive-qa/`，不把临时图片提交进库：

```js
(() => {
  const el = (selector) => document.querySelector(selector);
  const display = (selector) => (el(selector) ? getComputedStyle(el(selector)).display : null);
  return {
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    sidebar: display('.app-sidebar'),
    tabs: display('.app-tabs'),
    header: display('.app-header'),
    columns: el('.page-columns') ? getComputedStyle(el('.page-columns')).gridTemplateColumns : null,
  };
})()
```

判定要点：390 时 `sidebar: none`、`tabs: flex`；1024 时 `sidebar: flex`、`tabs: none`、`columns` 只有一列值；1280 时 `columns` 有两个值（主列 + 336px）；任何宽度都 `scrollWidth <= width`。`innerWidth` 显示的是 CSS 视口宽度，不是物理屏宽或 DPR。把这些结果写到 `docs/desktop-redesign/responsive-qa.md`，形态是一张「宽度 / 结果 / 备注」表和上面的 6 个动作检查清单，并注明运行日期、临时库位置和实际截图路径；只记录实际观察到的结果。如果失败，保留问题描述，不作为「已完成」。

- [ ] **Step 3: 更新设计文档的实际口径**

在 `docs/desktop-redesign/README.md` 的「版面口径 · 断点」后补一句：**断点由窗口宽度触发的 CSS 媒体查询实现，不区分设备；1024 以下为现有手机稿，1024–1279 为紧凑桌面，1280 以上为完整桌面。** 在末尾加「未纳入本次实现」短节，列出设计板里无现成数据源的周打卡矩阵、完成率、并置的今天打卡等，避免后面有人按效果图找不存在的功能。不要改已用的 `contact-sheet.png` 或六张预览图。

- [ ] **Step 4: 最终检查 diff 并提交**

```bash
git diff --check
git status --short
git diff --stat
git add docs/desktop-redesign/README.md docs/desktop-redesign/responsive-qa.md
git commit -m "docs(web): 补齐响应式桌面验收与本轮范围"
```

不要在这个提交里带 `node_modules`、求截图或临时文件。设计稿原有 PNG 不再修改。

执行提示：提交顺序、文档基线和临时 QA 数据统一按 Task 0；不要跳过 Task 0 直接写 Task 1。

---

## 完成标准

- 同一个地址、同一个 DOM 页面树，仅随窗口宽度在手机端 / 紧凑桌面 / 宽桌面之间切换；没有 UA 或手动模式。
- `<1024` 的手机视图保持原有行为；1024 和 1280 边界处、横竖屏切换和浏览器缩放时布局即时响应，不丢输入、不重新取数。
- 六页的桌面结构都用到本次加入的侧栏；Today / Schedule / Stats 的右栏、Settings 的分组排版、Pool / Routines 的网格按各自规则生效；表单弹层在桌面居中可用。
- `npm run typecheck`、`npm test`、`npm run build` 全通过；验收矩阵与已知未纳入范围写进文档。
