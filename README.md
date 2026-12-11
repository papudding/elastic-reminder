# 弹性任务清单（elastic-reminder）

单用户、手机优先的个人任务管理应用。核心模型是**弹性任务池 + 每日抽取 + 自动回库**：任务先进库，每天只抽 2～3 条，没做完的带着进度回库，第二天接着做。

需求来源：`弹性任务清单APP_需求PRD报告.docx`（V1.0）。功能需求与代码落点的对照见 [docs/prd-fr-map.md](docs/prd-fr-map.md)。

## 目录结构

```
packages/domain   领域层：数据模型与 zod 契约、仓储端口、纯规则、服务
apps/server       Express + node:sqlite，SQLite 仓储与 HTTP 接口
apps/web          Vite + React PWA，IndexedDB 本地数据层，手机优先界面
docs              PRD 功能需求映射
```

领域层不依赖任何端：Web 端（IndexedDB）与服务端（SQLite）各自实现同一组仓储端口，共用规则与服务。

## 命令

需要 Node ≥ 22.5（使用内置 `node:sqlite`）。

```bash
npm install
npm run dev        # 同时起 domain 监听编译、server（8787）、web（5173）
npm run typecheck
npm test
npm run build
```

服务端数据库默认落在 `~/.elastic-reminder/elastic-reminder.db`，可用 `ELASTIC_REMINDER_DB` 覆盖。
Web 端数据存在浏览器 IndexedDB 里，不依赖服务端进程（FR-110 / NFR-03）。

## 当前进度

**P0 已实现并在真实浏览器里验证过**：加任务 → 抽取 → 勾子任务 / 改进度 → 完成归档 → 未完成回库；固定项按周期投放、置顶、打卡即消失；手动换一条、放回库里；日类型与忙碌时段；删除二次确认；设置里改抽取粒度与条数。

- **领域层**：任务增删改归档、子任务拆分与勾选、进度记录、每日抽取（至少一条轻量）、固定项周期投放、今日列表、自动/手动回库、日类型与忙碌时段、设置读写。
- **Web 端**：四个页面（今日 / 任务库 / 固定项 / 设置）、快速加任务悬浮按钮、编辑与删除确认、忙碌时段录入。
- **服务端**：与领域层同套逻辑，读接口与写接口均可用，可用于脚本或外部调用。
- **测试**：领域层规则与服务、SQLite 接口、IndexedDB 本地容器共 84 项。

抽取口径：默认按设置里的下限抽（默认 2 条），手动触发可指定条数；忙碌时段把当天窗口占满时不抽取。时段排布与推荐（FR-73/74）属 P1。

## PRD 附录 B 待确认项

以下口径 PRD 未定，当前实现取默认值，改动集中在 `packages/domain/src/constants.ts` 与 `settingsSchema`：

- 忙碌时段来源：手填（已按手填建模，未做日历导入）。
- AI 服务与模型选型：未定。
- 滞留阈值：提醒 365 天、冷冻 180 天。
- 外部 AI 接口鉴权与可写字段范围：未定。
- 每日抽取上限：设置里允许 1～5，默认 2～3。
- 云同步：MVP 纯本地。
