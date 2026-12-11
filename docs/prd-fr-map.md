# PRD 功能需求 → 代码落点

状态说明：**已实现**（有代码与测试）、**留桩**（签名齐全，调用抛 `NotImplementedError`，HTTP 501）、**占位**（P1/P2 只留接口）、**未建**（本期不落）。

## 4.1 任务库管理

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-01 | P0 | `domain/src/services/taskPoolService.ts`、`server/src/routes/tasks.ts` | 留桩 |
| FR-02 | P0 | `taskPoolService.addSubtask / toggleSubtask` | 留桩 |
| FR-03 | P0 | `taskPoolService.setProgress`、`domain/src/rules/progress.ts` | 规则已实现，服务留桩 |
| FR-04 | P0 | `domain/src/model/task.ts`（`tags` / `weight`） | 字段已定义 |
| FR-05 | P1 | `model/task.ts`（`estimatedMinutes`） | 字段已定义 |
| FR-06 | P1 | `domain/src/ports/repositories.ts`（`TaskFilter`）、`server/src/repositories/sqliteTaskRepository.ts` | 仓储层已实现 |

## 4.2 每日抽取

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-10 | P0 | `domain/src/services/drawService.ts`、`constants.ts`、`settings.drawCountMin/Max` | 留桩 |
| FR-11 | P0 | `domain/src/rules/drawCandidate.ts` | 已实现 |
| FR-12 | P0 | `drawService.draw` | 留桩 |
| FR-13 | P0 | `rules/drawCandidate.ts`（只取 `status = pool`） | 已实现 |
| FR-14 | P0 | `todayService.replaceEntry` | 留桩 |
| FR-15 | P0 | `settings.drawGranularity`、`settingsService.updateSettings` | 留桩 |
| FR-16 | P1 | `settings.workdayTagRatio / weekendTagRatio` | 字段已定义 |
| FR-17 | P1 | `settings.drawEngine`、`domain/src/ports/aiAdvisor.ts` | 占位 |

## 4.3 今日列表与进度回收

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-20 | P0 | `domain/src/services/todayService.ts`（`getToday`） | 已实现 |
| FR-21 | P0 | `todayService.recycleUnfinished` | 留桩 |
| FR-22 | P0 | `todayService.returnToPool` | 留桩 |
| FR-23 | P0 | `rules/progress.deriveProgress` | 已实现 |
| FR-24 | P0 | `todayService.completeEntry`、`rules/status.ts` | 留桩 |
| FR-25 | P0 | 前端二次确认弹窗 | 未建 |

## 4.4 每日固定打卡与周期

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-30 | P0 | `domain/src/services/routineService.ts`、`server/src/routes/routines.ts` | 列表已实现，写入留桩 |
| FR-31 | P0 | `rules/drawCandidate.ts`（只抽 `kind = flexible`） | 已实现 |
| FR-32 | P0 | `todayService.getToday`（固定项置顶、已完成不展示） | 已实现 |
| FR-33 | P0 | `rules/cycle.isRoutineActive`、`routineService.materializeForDate` | 规则已实现，投放留桩 |
| FR-34 | P1 | `dayContext.cycleOverride`、`rules/cycle.isRoutineActive` | 已实现 |

## 4.5 日类型与忙碌时段

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-40 | P0 | `domain/src/services/dayContextService.ts` | 读取已实现，写入留桩 |
| FR-41 | P0 | `domain/src/rules/busy.ts`、`dayContextService.addBusyBlock / removeBusyBlock` | 规则已实现，写入留桩 |
| FR-42 | P1 | `rules/busy.freeWindows` | 已实现 |

## 4.6 每日回顾节点（P1）

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-50～FR-53 | P1 | `domain/src/services/reviewNodeService.ts`、`settings.reviewNodes`、`ports/notifier.ts` | 占位 |

## 4.7 长期滞留任务治理

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-60～FR-62 | P1 | `domain/src/services/staleGovernanceService.ts`、`settings.staleRemindDays` | 占位 |
| FR-63 | P2 | `staleGovernanceService.freezeStale`、`task.status = frozen` | 占位 |

## 4.8 AI 能力

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-70～FR-74 | P1 | `domain/src/ports/aiAdvisor.ts` | 占位 |
| FR-75 | P1 | `domain/src/services/naturalLanguageService.ts` | 占位 |
| FR-76 | P2 | 外部 AI 写库接口与鉴权 | 未建 |

## 4.9 统计与复盘

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-80 | P1 | `domain/src/services/statsService.ts` | 占位 |
| FR-81 | P2 | `statsService.poolHealth` | 占位 |

## 4.10 手机端交互

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-90～FR-93 | P0 | `web/src/pages/*`、`web/src/components/AppShell.tsx`、`QuickAddFab.tsx` | 页面占位，未接数据层 |
| FR-94 | P1 | 语音 / 对话加任务 | 未建 |

## 4.11 外部集成

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-100 | P2 | 系统提醒单向联动 | 未建 |

## 4.12 权限与安全

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-110 | P0 | 服务端无账号体系；Web 端目标为本地 IndexedDB | 服务端已满足，Web 未建 |
| FR-111 | P1 | 外部 AI 接口鉴权 | 未建 |
| FR-112 | P0 | 同 FR-25 | 未建 |
