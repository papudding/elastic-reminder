# 响应式桌面验收记录（2026-12-20）

- 分支：`feat/responsive-desktop`；被测提交 `b8180a6`（六页布局矩阵）；之后 `c07f313` 只补弹层键盘 / 焦点，弹层截图与键盘检查在其后复验；最终评审后又补了 IME 组字时忽略 Esc 的小守卫（不改视觉，也不改下列数值）。
- 运行日期：2026-12-20（CST）。
- QA 临时库：`/var/folders/48/y0ggy8217d59rck1_12vdprw0000gp/T//elastic-reminder-qa.rcJohh`（从 `.data` 拷贝，未写用户 `.data`）。
- 服务：API `http://127.0.0.1:8787`；Web `http://localhost:5173`（本机 Vite 默认只监听 `[::1]:5173`，`127.0.0.1:5173` 不可达；API 正常）。
- 浏览器：ego-browser 新开的 agent task space（页面 `p1`），仅对 `http://localhost:5173` 做 origin 级 `Storage.clearDataForOrigin` 后 reload；未触碰用户自己的浏览器空间。视口用 CDP `Emulation.setDeviceMetricsOverride`（390–1023 设 `mobile:true`；390 的 DPR 为 2，其余为 1），截图用 `Page.captureScreenshot` 按视口裁剪。
- 种子：31 条去重任务（`draw` 后 15 条在库顶层弹性、2 条今日、8 条归档、2 条子任务、4 个固定项，含 1 条滞留任务与 1 个 50% 子任务父项）、12 周完成记录（每周 1–4 条）、12-20 共 4 段忙碌（其中 2 段带备注）、未来 7 天 3 段安排 + 2 条约期。今日 `openDay` 后实际显示 2 条今日抽取（给妈妈打电话 15:45–15:55、整理浏览器书签栏 15:30–15:45）+ 2 条固定项（每天喝水 09:00、晚间阅读 30 分钟 21:00）。
- 截图目录：`/tmp/elastic-reminder-responsive-qa/`（**不入库**）。矩阵截图为 `matrix-<宽>x<高>-<屏>.png`（六页 + `运维` + `modal`，8 个宽度共 64 张，另 1024 三张 `-full.png`）；辅助证据有 `look-*.png`、`dark-1440-today.png`、`toast-1440.png`、`toast-1024.png`。改动前手机基线在 `/tmp/elastic-reminder-responsive-baseline/`（六页 390×844、DPR2，780×1688）。原始数值在 `/tmp/elastic-reminder-responsive-qa/{matrix1,matrix2,actions,modal-a11y,toast,dark-short}.json`。
- 说明：验收当天的任务时段（15:30 之后）在 16:00 后会自然显示「已过期」；截图与基线的这一处差异来自时间推进，不是布局改动。

## 宽度矩阵

同一个页面里用 CDP 改窗口大小，不刷新。**每个宽度都看了六页 + 运维 +「今日完成」确认弹层**；下表列的是实际读取值。所有 64 个组合里 `document.documentElement.scrollWidth === window.innerWidth`，**无横向滚动**。

| 宽度 × 高 | innerWidth / scrollWidth | sidebar / tabs / header | 页面宽度 | 今日 / 日程 / 统计的分栏轨 | 任务库 / 固定项 | 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| 390 × 844 | 390 / 390 | none / flex / flex | 358 | 手机单列（未启用 grid） | 单列 / 单列 | ✅ 手机：底部 Tab、FAB、页头在；无侧栏 |
| 768 × 1024 | 768 / 768 | none / flex / flex | 558（600 纸面居中） | 手机单列 | 单列 / 单列 | ✅ 仍是手机 |
| 1023 × 800 | 1023 / 1023 | none / flex / flex | 558 | 手机单列 | 单列 / 单列 | ✅ 临近断点不漏侧栏 |
| 1024 × 768 | 1024 / 1024 | flex(72) / none / none | 888 | `888px` 单列上下堆叠 | 434+434 两列 / 436+436 两列 | ✅ 紧凑桌面 |
| 1279 × 800 | 1279 / 1279 | flex(72) / none / none | 1143 | `1143px` 单列上下堆叠 | 561.5×2 / 563.5×2 | ✅ 紧凑桌面边界 |
| 1280 × 800 | 1280 / 1280 | flex(216) / none / none | 984 | `624px 336px` | 314.664×3 / 484×2 | ✅ 宽桌面起点，rail 回右栏 |
| 1440 × 900 | 1440 / 1440 | flex(216) / none / none | 1144 | `784px 336px` | 368×3 / 564×2 | ✅ 设计基准列宽 |
| 1920 × 1080 | 1920 / 1920 | flex(216) / none / none | 1144（居中） | `784px 336px` | 368×3 / 564×2 | ✅ 内容不被拉满 |

补充实测：`运维` 在全部 ≥1024 宽度下页面宽 860（左对齐，不居中）；<1024 时沿用 358 / 558。弹层实测（「今日完成」确认框）：1024 起中心与视口中心重合（1024→512,384；1279/1280→640,400；1440→720,450；1920→960,540），对话框宽 480；<1024 仍居中贴底（手机底部弹层，既有样式）。1024×600 时对话框高 231、`max-height` 516px（86dvh）、`overflow-y:auto`、`.overlay` 为 center；这个状态下 231 < 516，`scrollHeight == clientHeight == 229`，**未出现内部滚动**（上限与滚动容器已就位）。

## 六个动作检查

1. **1279 ↔ 1280 ↔ 1279 不刷新，状态不丢** — ✅
   - 任务库搜索「的」→ 6 张卡，1279→1280→1279 全程仍是任务库 / 查询值「的」/ 6 张卡，`scrollY = 156` 未跳回顶部。
   - 设置页「每天抽几条（下限）」从 2 改 3（显示「已保存」），在 1279 / 1280 仍是 3；改回 2 后 API `drawCountMin = 2`。
   - 日程「加一段」表单展开、标题填入「QA 草稿：拖窗口不丢」；跨 1279↔1280 表单仍在、值不变。
   - 今日「今日完成」确认弹层开着，跨 1279↔1280 仍开（标题「今日完成？」、中心 640,400）；随后取消。
2. **390 保存时间线视图 → 1280/1440 两列 → 回 390 仍是时间线 → 刷新保持** — ✅
   - 390：`data-view="timeline"`、localStorage `elastic-reminder.today-view=timeline`，primary `none`、rail `block`、view-switch `flex`。
   - 1280：data-view 仍 timeline，primary/rail 都 `block`，view-switch `none`，`624px 336px`；1440：仍两列 `784px 336px`。
   - 回 390：primary `none`、rail `block`、view-switch `flex`，localStorage 仍 timeline。
   - reload 后仍 data-view=timeline；时间线 `scrollTop=384`、clientHeight 336、scrollHeight 853，`timeline-now` 在可见区域内（首次可见聚焦已恢复）。
3. **1440 聚焦侧栏「说一句」→ 200% 缩放 → 手机模式 → 恢复** — ✅（用 CDP 把 CSS 视口设为 720×450、DPR2 模拟 1440 下 200% 缩放）
   - 1440 聚焦 `.sidebar-chat` 成功；720 宽时 sidebar `none`、tabs `flex`、header `flex`、scrollWidth 720、activeTitle 今日；恢复 1440 后 sidebar `flex`、tabs `none`、scrollWidth 1440。
   - 源码没有 `matchMedia` / `useWindowWidth` 等 JS 布局切换，也没有用 window resize 监听切布局（既有 `DraggableFab` 的 resize 只维护自身拖动位置）；本轮新增的 `DayTimeline` `ResizeObserver` 只负责时间线从隐藏变可见后的聚焦滚动，不是断点判断。
4. **每个宽度 `document.documentElement.scrollWidth <= window.innerWidth`** — ✅（见上表；64 个组合全部相等）。
5. **1024 / 1440 键盘 Tab：顺序、焦点环、弹层焦点** — ✅（首轮发现弹层没有 Esc / 焦点管理，`c07f313` 补上后复验）
   - 1024 与 1440 的前 10 步完全一致：六个侧栏项（今日→任务库→日程→固定项→统计→设置）→ 说一句 → 记一条 → 今日完成 → 页面正文（day-context）；1440 继续的第 11–12 步是「任务 2」「固定项 2」chip。隐藏的底部 Tab 不在焦点序列。每一步 `outline: solid 2px`。
   - 弹层：打开后焦点进到「取消」；Tab 在「取消」↔「确认收工」间循环；Esc 关闭并把焦点还给「今日完成」；用「取消」关闭同样回到「今日完成」。说一句 / 记一条的聊天与快速加表单也支持 Esc 并回到对应入口（说一句→说一句；记一条→记一条）。
6. **深色系统偏好** — ✅
   - CDP `prefers-color-scheme: dark`：body/侧栏背景 `rgb(23,20,15)`、卡面 `rgb(38,33,26)`，沿用原 dark tokens，无横向溢出；截图 `dark-1440-today.png`。`desktop.css` 没有 `#hex` / `rgb()` / `hsl()` 颜色字面值。

## 补充观察

- **toast**：在今日卡片点「+10」实际触发（「已 +10」/「撤销」）：1440 中心 x=828（主区中心，非视口中心 720），1024 中心 x=548，CSS 设 `bottom:24px`（入场动画期间实测 bottomGap 20–23px）；点「撤销」后 API 进度回到 0。截图 `toast-1440.png`、`toast-1024.png`。
- **手机基线**：`<1024` 下新增的布局规则只有两条 `display:none`（`[data-view=list] .today-rail` / `[data-view=timeline] .today-primary`）；其余是既有 T1 的 `.app-sidebar { display:none }` 与 `:root` 变量。390 列表对照 `today-390.png`：结构与顺序一致，内容差异只有时间推进产生的「已过期」badge（卡片因此变高、后续块下移），不是新增包裹层造成的间距变化。pool / routines / stats / settings 的基线对比只剩滚动条像素差；schedule 的差异来自时间线按 now 重新聚焦与时间推进。390 时间线视图只有页头、`page-meta`、view-switch、时间线；页级摘要 / 告警 / 错误 / 加载 / 空态 / 弹窗在两种 view 下都可见（首轮验收发现它们被藏进 primary，已修）。
- **任务库 / 固定项网格**：1024 起任务库两列，1280 起三列（1440 列宽 368 = 设计基准）；固定项 1024 起两列、1280 也保持两列。展开某张卡只增该行高度（`align-items:start`）。
- **1280 的紧凑边界**：列宽为 `624 + 24 + 336 = 984`（=1280−216−80）；1279 为单列 `1143`（=1279−72−64），二者没有中间态泄漏。

## 已知限制 / 未纳入

- **手机 `view=timeline` 只显示「原来的时间线」**（本轮裁定）：计划映射表把 `day-context`、`item-tabs`、任务卡、抽取按钮、忙碌区与 `BusyBlockForm` 归入 `today-primary`，brief 的 base 规则在 `data-view="timeline"` 时隐藏 primary；这与「<1024 手机保持原有行为」的字面要求冲突。按 Task 2 Step 3 验收第 2 条「390 切到时间线：仍只看到原来的时间线，不出现主列标题」，本轮裁定时间线视图只保留页头、page-meta、view-switch 与时间线；因此 390 时间线看不到 `day-context` / 忙碌时段 / 抽取按钮 / 操作 notice（旧版可见）。页级摘要、告警、错误、加载、空态与弹窗在两种 view 下都可见。若要保留旧手机时间线的全部内容，另立需求把这些块移回页级。
- **时间线短块压字（既有）**：相邻的 10–15 分钟任务块因 `MIN_BLOCK_HEIGHT = 26` 会互压标签；390 时间线视图与 1440 rail 都出现，属 `DayTimeline` 既有行为，本轮不改数据逻辑。
- **桌面 rail 里「还有 N 条没排时段，切回列表处理」** 文案来自既有 `DayTimeline`，桌面两列同屏没有「切回列表」动作（既有文案，未改）。
- **`:has` / `:empty` 增强**：空 rail 时 1280 起收起第二列；需要 Chrome 105+ / Safari 15.4+ / Firefox 121+。不支持的浏览器只是空 rail 多占 336px，不破版。加载完成时 1280 列宽会从单列切回两列（小位移）。
- **运维「← 返回设置」只在口令态**（既有）：正常态没有该按钮，从侧栏或底部「设置」返回；本轮未改。
- 设计板中无现成数据源的周打卡矩阵、完成率、KPI 三卡、并置的今天打卡等未实现，见 [README 的未纳入清单](README.md#未纳入本次实现)。桌面端沿用现有字阶与控件，未按设计板改成 44px 标题 / 14px 正文。
- 未验：真实触屏 / iPad 物理设备、浏览器 UI 缩放菜单（用 CDP 等效视口）、真实 Bark 推送、口令态运维页；上述不构成本轮响应式改造的阻塞项。
