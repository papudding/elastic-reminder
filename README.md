# 弹性任务清单（elastic-reminder）

单用户、手机优先的个人任务管理应用。核心模型是**弹性任务池 + 每日抽取 + 自动回库**：任务先进库，每天只抽 2～3 条，没做完的带着进度回库，第二天接着做。

需求来源：`弹性任务清单APP_需求PRD报告.docx`（V1.0）。功能需求与代码落点的对照见 [docs/prd-fr-map.md](docs/prd-fr-map.md)。

## 目录结构

```
packages/domain   领域层：数据模型与 zod 契约、仓储端口、纯规则、服务
apps/server       Express + node:sqlite，SQLite 仓储与 HTTP 接口
apps/web          Vite + React PWA，手机优先外壳
docs              PRD 功能需求映射
```

领域层不依赖任何端：Web 端与服务端各自实现仓储端口，共用同一套规则与服务。

## 命令

需要 Node ≥ 22.5（使用内置 `node:sqlite`）。

```bash
npm install
npm run dev        # 同时起 domain 监听编译、server（8787）、web（5173）
npm run typecheck
npm test
npm run build
```

数据库默认落在 `~/.elastic-reminder/elastic-reminder.db`，可用 `ELASTIC_REMINDER_DB` 覆盖。

## 当前进度

骨架阶段，已验证：类型检查、单测（32 项）、服务端启动与读接口、Web 构建与 PWA service worker 生成。

- **已实现**：数据模型与校验、SQLite 表结构与仓储、周期匹配、进度汇总、状态流转校验、忙碌时段与空闲缝隙、抽取候选过滤、今日列表组装。
- **留桩**：所有写路径（新增/编辑/删除任务、抽取、回库、固定项投放、日类型与忙碌时段写入）签名齐全，调用抛 `NotImplementedError`，接口返回 501 并带 FR 编号。
- **占位**：P1 / P2 的 AI、回顾节点、滞留治理、统计只留接口。
- **未接**：Web 页面只有外壳与占位内容，尚未接入本地 IndexedDB 数据层（`apps/web/src/data/container.ts` 是接入点）。

## PRD 附录 B 待确认项

以下口径 PRD 未定，当前实现取默认值，改动集中在 `packages/domain/src/constants.ts` 与 `settingsSchema`：

- 忙碌时段来源：手填（已按手填建模，未做日历导入）。
- AI 服务与模型选型：未定。
- 滞留阈值：提醒 365 天、冷冻 180 天。
- 外部 AI 接口鉴权与可写字段范围：未定。
- 每日抽取上限：设置里允许 1～5，默认 2～3。
- 云同步：MVP 纯本地。
