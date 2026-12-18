# PRD 功能需求 → 代码落点

状态说明：**已实现**（有代码与测试）、**留桩**（签名齐全，调用抛 `NotImplementedError`）、**占位**（P1/P2 只留接口）、**未建**（本期不落）。

## 4.1 任务库管理

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-01 | P0 | `domain/src/services/taskPoolService.ts`、`server/src/routes/tasks.ts`、`web/src/components/PoolTaskCard.tsx` | 已实现 |
| FR-02 | P0 | `taskPoolService.addSubtask / toggleSubtask / removeSubtask`、`services/parentProgress.ts`、`web/src/components/PoolTaskCard.tsx`、`web/src/components/TodayCard.tsx` | 已实现（任务库与今日卡片都能直接拆子任务；拆错了可在子任务行上「撤销」，动过的子任务不给删，提示走归档；新增、撤销、删除子任务后父进度按完成比例重算） |
| FR-03 | P0 | `taskPoolService.setProgress`、`domain/src/rules/progress.ts` | 已实现 |
| FR-04 | P0 | `model/task.ts`（`tags` / `weight`）、`model/tags.ts`、快速加任务与编辑表单 | 已实现（自由多标签，最多 10 个、单条 20 字；工作 / 个人为系统标签） |
| FR-05 | P1 | `model/task.ts`（`estimatedMinutes`）、快速加任务与编辑表单录入、卡片展示 | 已实现 |
| FR-06 | P1 | `ports/repositories.ts`（`TaskFilter`）、任务库筛选 chips 与顶部标签栏（含「已归档」视图与「放回库里」） | 已实现（状态筛选 + 派生标签栏单选，标签去重计数、可叠加搜索；「无标签」筛选；标签查询做归一化） |

## 4.2 每日抽取

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-10 | P0 | `domain/src/services/drawService.ts`、`constants.ts`、`settings.drawCountMin/Max` | 已实现 |
| FR-11 | P0 | `domain/src/rules/drawCandidate.ts` | 已实现 |
| FR-12 | P0 | `domain/src/rules/drawSelection.ts` | 已实现 |
| FR-13 | P0 | `rules/drawCandidate.ts`（只取 `status = pool`） | 已实现 |
| FR-14 | P0 | `todayService.replaceEntry`、`drawService.drawSpecific` | 已实现 |
| FR-15 | P0 | `settings.drawGranularity`、`settingsService.updateSettings` | 已实现 |
| FR-16 | P1 | `settings.workdayTagRatio / weekendTagRatio`、`rules/drawSelection.ts`（配额）、设置页比例录入 | 已实现 |
| FR-17 | P1 | `settings.drawEngine`、`apps/server/src/ai/deepSeekAdvisor.ts`、`apps/server/src/advisor.ts`（按 key 取顾问）、`POST /api/advisor/draw`、`apps/web/src/data/httpAdvisor.ts`、设置页「AI 抽取」（引擎开关、模型与配置状态、测试连接） | 已实现（服务端 DeepSeek provider；手机端在线时走同源无状态建议端点，502 自动重试一次，失败退回规则；key 只在服务端 env） |

## 4.3 今日列表与进度回收

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-20 | P0 | `domain/src/services/todayService.ts`（`getToday`） | 已实现 |
| FR-21 | P0 | `todayService.recycleUnfinished`、`dailyFlowService.closeDay`、`todayService.syncTodayStatus`（清单与任务状态双向对账） | 已实现（「今天」却不在清单的放回库；清单里有条目却还写着「在库」的归位成今天，任务库徽标与「放进今日」不再和今日清单打架） |
| FR-22 | P0 | `todayService.returnToPool` | 已实现 |
| FR-23 | P0 | `rules/progress.deriveProgress`、`services/parentProgress.ts` | 已实现（父进度在子任务新增、勾选、撤销、删除与完成时统一重算；`taskPoolService.reconcileSubtaskProgress` 在服务端启动时校正历史漏算数据） |
| FR-24 | P0 | `todayService.completeEntry`、`rules/status.ts`、`taskPoolService.archiveTask / restoreTask` | 已实现（归档可在任务库查看并放回库里，进度归零；今日页进度没满时点「完成」先弹确认（没有子任务时）再补满 100 完成；有子任务的任务要先勾完子任务，不会被自动补满；完成时还会校验子任务全部勾完，挡住进度缓存写坏的情况；弹性任务完成后不给撤销） |
| FR-25 | P0 | `web/src/components/ConfirmDialog.tsx`、删除任务 / 删除固定项 / 降级 / 「今日完成」 / 数据导入二次确认 | 已实现（应用里没有「清空进度」这个动作，进度只能 ±10 或勾子任务，故无对应确认） |

## 4.4 每日固定打卡与周期

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-30 | P0 | `domain/src/services/routineService.ts`、`server/src/routes/routines.ts` | 已实现 |
| FR-31 | P0 | `rules/drawCandidate.ts`（只抽 `kind = flexible`） | 已实现 |
| FR-32 | P0 | `todayService.getToday`（固定项置顶、已完成不展示） | 已实现 |
| FR-33 | P0 | `rules/cycle.isRoutineActive`、`routineService.materializeForDate` | 已实现 |
| FR-34 | P1 | `dayContextService.setCycleOverride`、`todayService.skipEntry`、`routineService.demoteToFlexible / skipCounts`、`settings.skipSuggestThreshold`、今日页周期 chips 与固定项隐藏、固定项页降级与跳过提示 | 已实现（跳过次数＝近 30 天隐藏次数，达阈值提示降级进弹性库，不自动降级） |

## 4.5 日类型与忙碌时段

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-40 | P0 | `domain/src/services/dayContextService.ts`、今日页日类型切换 | 已实现 |
| FR-41 | P0 | `rules/busy.ts`、`dayContextService.addBusyBlock / removeBusyBlock`、今日页录入 | 已实现（当天窗口被占满时不抽取；时段排布见 FR-73 / FR-74） |
| FR-42 | P1 | `rules/busy.freeWindows`、`drawService.draw`（缝隙过滤与碎片优先）、`apps/web/src/app/freeSlots.ts`、今日页「今天哪几个时段有空」chips | 已实现（勾选有空的时段，未勾选的块写入忙碌时段供抽取跳过；已有忙碌时段压着的块标为已占用不可改） |

## 4.6 每日回顾节点（P1）

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-50～FR-53 | P1 | `domain/src/services/reviewNodeService.ts`、`rules/review.ts`（`dueReviewNode`）、`settings.reviewNodes` + `settings.closingTime`、`ports/notifier.ts`、`server/src/review/nodeScheduler.ts` + `reviewRunStore.ts`（服务端调度，页面关着也跑）、`server/src/reminders/*`（Bark 发送）、`GET/PUT/POST /api/reminders/*` | 已实现（节点开清单 / 回收 / 补抽 / 收官全部在服务端执行，每 30 秒一查、启动补跑最近一个过期节点，跑过的记 `review-runs.json`；日间回顾只收已到点或没排时段的弹性任务，补抽按回收条数；收官时间独立可配，默认 22:00；打开新的一天前会把以前几天没回收的条目放回总库；通知走 Bark，`BARK_KEY` 没配只记日志） |

## 4.7 长期滞留任务治理

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-60～FR-62 | P1 | `domain/src/services/staleGovernanceService.ts`、`settings.staleRemindDays`、任务库滞留筛选与扫库排序、`GET /api/stale/remind`、`GET /api/stale/sweep` | 已实现 |
| FR-63 | P2 | `staleGovernanceService.freezeStale / unfreeze`、`task.status = frozen`、任务库冷冻区与一键冷冻 | 已实现（手动触发，不自动冷冻） |

## 4.8 AI 能力

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-70 | P1 | `drawService.draw`（AI 分支）、`apps/server/src/ai/suggestionMap.ts`（提示词 + 输出校验）、`packages/domain/src/rules/history.ts`（近 7 天完成情况）、`today_entries.ai_reason`、今日卡片「AI：…」 | 已实现（提示词含候选、当天忙碌时段、可排空档、午休、当前时间与近期完成情况；换掉/放回会写 `tasks.rejected_at`，下次提示词点名「别再推荐」） |
| FR-71 | P1 | `packages/domain/src/rules/rhythm.ts`、`apps/server/src/ai/suggestionMap.ts`（节奏提醒段落）、`apps/web/src/data/httpAdvisor.ts` | 已实现（口径：近 90 天、样本 ≥3、完成率 <50% 才提醒避开；只统计排过建议时段的弹性条目，提醒只进 AI 提示词） |
| FR-72 | P1 | `drawService.applySuggestions`（非法 id 丢弃、名额截断、强制一条轻量）+ 既有「换一条 / 放进今日」作为人工纠偏 | 已实现 |
| FR-73～FR-74 | P1 | `domain/src/rules/schedule.ts`（`freeSchedulingWindows` / `slotFitsWindows`）、`domain/src/rules/durationBias.ts`、`domain/src/services/scheduleService.ts`、`todayService.setEntrySlot`、`POST /api/schedule/:date`、今日卡片建议时段与调整 / 忽略、设置页「排布校准」 | 已实现（规则版：固定项优先、重→轻、默认时长 15/30/60 分钟；从工作日 / 周末各自的起点到终点（工作日默认 17:00，周末默认 22:00）扣掉午休、忙碌与已占用时段；AI 建议时段落库前按同一套空档校验，不合格的丢掉再走规则补位；习惯学习按「排布原值 vs 用户改成的时长」学一个全局倍数：近 14 天 ≥3 条调整才生效、夹在 0.5～2 倍、排布时把 `suggested_slot` 一起落库，自动排进去的不算调整；拖拽改为点选调整） |
| FR-75 | P1 | `domain/src/services/naturalLanguageService.ts`、`POST /api/advisor/parse`、`apps/server/src/ai/suggestionMap.ts`（`toTaskIntents`）、`apps/web/src/components/ChatSheet.tsx`（已把「说一句」并入 AI 对话） | 已实现（解析走服务端无状态端点；意图先预览、确认后落库，删除必须单独勾选；按星期几的周期已支持；AI 意图可带自由标签，落库归一化与手工一致） |
| FR-76 | P2 | `apps/server/src/routes/external.ts`、`POST /api/external/tasks`、`PATCH /api/external/tasks/:id`、`DELETE /api/external/tasks/:id` | 已实现（只允许在库弹性任务的标题 / 备注 / 标签 / 轻重 / 预估耗时） |

## 4.9 统计与复盘

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-80 | P1 | `domain/src/services/statsService.ts`、`GET /api/stats/weekly`、Web 统计页 | 已实现 |
| FR-81 | P2 | `statsService.poolHealth`、`GET /api/stats/health`、统计页库健康度卡片 | 已实现 |

## 4.10 手机端交互

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-90～FR-93 | P0 | `web/src/pages/*`、`AppShell.tsx`、`TodayCard.tsx`、`PoolTaskCard.tsx` | 已实现（FR-91 下拉换一条：卡片头按住下拖过阈值直接换，选择面板仍在「换一条」按钮） |
| FR-94 | P1 | `apps/web/src/components/ChatSheet.tsx`（已把「说一句」并入 AI 对话）（「说一句」文本入口 + 浏览器语音识别能力检测，不支持时给出说明） | 已实现（接线已用注入的假识别引擎实测；真实麦克风与浏览器识别服务本身未测） |

## 4.11 外部集成

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-100 | P2 | `apps/server/src/reminders/appleScriptReminders.ts`、`apps/server/src/reminders/push.ts`、`ELASTIC_REMINDER_SYSTEM_REMINDERS` | 已实现（默认关闭；只推送不读不改；仅抽成今日项时推，手动放进今日不推；测试用注入的 execFile，未碰真实提醒事项） |

## 4.12 权限与安全

| 编号 | 优先级 | 落点 | 状态 |
| --- | --- | --- | --- |
| FR-110 | P0 | 单用户本地服务：数据在服务端 SQLite，页面经 `/api/repos` 读写，无账号体系 | 已实现（2026-12-12 从 IndexedDB 迁到服务端，老数据一次性导入） |
| FR-111 | P1 | `apps/server/src/auth.ts`（`createExternalAuthMiddleware`）、`ELASTIC_REMINDER_EXTERNAL_TOKEN` | 已实现（独立 token；未配置时外部接口整体 503；外部 token 不能读写其他接口） |
| FR-112 | P0 | 同 FR-25；自然语言里的删除必须单独勾选确认（AI 对话） | 已实现 |

## 非功能需求

| 编号 | 落点 | 状态 |
| --- | --- | --- |
| NFR-01 轻量 | PWA 首屏即今日列表 | 已实现，已实测（390×844 视口：首屏可放 4 张今日卡片，默认上限 3 条；冷启动 domInteractive 262ms / 二次加载 35ms，本机 localhost） |
| NFR-02 随手可用 | 悬浮快加、卡片内直接操作 | 已实现，已实测（快加 2 次点击、勾选子任务 1 次、查看 0 次） |
| NFR-03 离线可用 | PWA service worker 缓存外壳 | 已按要求放弃（数据在服务端，断网时外壳能渲染但读写失败，页面提示「连不上服务端」；取舍已与用户确认） |
| NFR-04 防误触 | `ConfirmDialog` 二次确认、进度 ±10 可撤销 | 已实现 |
| NFR-05 通知克制 | `settings.notificationsEnabled`、节点勾选 | 已实现 |
| NFR-06 数据可携 | `domain/src/services/exportService.ts`、`domain/src/services/importService.ts`、`GET /api/export`、`POST /api/import`、设置页「导出数据 / 数据导入」 | 已实现（导出含任务、计划、设置与日上下文；导入为同 id 覆盖、本地其余数据保留） |
| NFR-07 隐私 | 纯本地数据，无账号、无上云；设置页开启 AI 时写明候选字段会发给服务端 | 已实现 |

## 增补（2026-12-12，用户提出的两项）

| 项 | 落点 | 状态 |
| --- | --- | --- |
| 今日时间线视图 | `apps/web/src/app/timeline.ts`（纯函数：窗口、分道、时刻线）、`apps/web/src/components/DayTimeline.tsx`、今日页「列表 / 时间线」切换（`elastic-reminder.today-view`） | 已实现，10 项单测；点块回列表并定位卡片；固定项按周期着色 |
| 语音输入的可用性提示 | `apps/web/src/app/voice.ts`（`voiceAvailability` / `voiceHint`）、AI 对话 | 已实现，4 项单测；http 打开提示换 https，无接口的浏览器提示改打字；语音只在 https 或 localhost 生效（Web Speech 的硬限制） |
| 固定项到点确认提醒（FR-52 增补） | `apps/server/src/ack/scheduler.ts`（到点推送 / 3 分钟重试 / 5 次放弃 / 到点时间取条目当日时段）、`ack/store.ts`（`routine_acks` 表）、`ack/token.ts`（HMAC 签名链接）、`routes/ack.ts`（`GET /ack/:date/:entryId` 确认页 + `/api/ack` 状态与确认接口）、`apps/web/src/app/routineOrder.ts`（置顶拆分）、`RoutineChecklist.tsx` 清单页「已开始 / 已提醒 n/5 / 本次没开始」 | 已实现，23 项单测（调度 10、路由 8、清单置顶 5）；Bark 推送带 `url`，点开即确认；到点时间跟条目当天实际排的时段走，挪过时段就按新时段提醒；确认后不再提醒，5 次没确认记 `abandoned`；页面开着每 20 秒对一次 `/api/ack`，切回前台补一次整页读，「确认开始」不用切页签才出现（真实浏览器验证过）；清单里要确认的条目单独顶到分类之上（分类折叠也挡不住），确认后回自己的分类 |
| 弹性任务开始前提醒（FR-52 增补） | `apps/server/src/reminders/taskStartScheduler.ts`、`settings.taskRemindMinutes`、设置页「任务开始前提醒」 | 已实现，7 项单测；按今日条目实际时段提前 N 分钟推 Bark（默认 10 分钟，可关），挪时段后按新时段再提醒；到点前才排进来的任务会按剩余分钟补一条，开始后 5 分钟内还补最后一条；固定项不重复推，仍走到点确认提醒 |
| 固定项的固定时间 | `task.fixedTime`（`HH:mm`）、`suggestSlots` 的 `fixedStart`、`RoutineService.setFixedTime`、固定项页的时间输入 | 已实现；SQLite 加 `fixed_time` 列（SCHEMA_VERSION 7），排布钉点、当天立即挪位，8 项单测（规则 3、服务 3、迁移 2） |


## 增补（2026-12-12，对话式操控）

- `POST /api/chat`：`{ messages }` → `{ reply, actions }`，模型（DeepSeek）在服务端调用受控工具，直接读写 SQLite。
- 工具在 `apps/server/src/chat/actions.ts`：今日/库列表、加改任务、改进度、完成、放回库、换一条、改时段、跳过固定项、建/降级固定项、抽一条、改今天设定、归档/恢复、周统计。
- 刻意不做：删除任务、今日完成收工——不可撤销，留在卡片上点。
- 页面 `apps/web/src/components/ChatSheet.tsx`，入口是顶栏「AI」；改过数据后广播 `elastic:refresh`，各页重新拉一次。
