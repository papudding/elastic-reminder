# CI 测试确定性修复

- 日期：2026-12-17
- 状态：已确认，按方案落地

## 现象

CI run `50023220698` 的 22 个失败分成两组：

- 18 个时区失败：测试用 `+08:00` 构造时刻，生产代码读进程本地时间；CI 是 UTC。
- 4 个 Docker 环境失败：测试假设没有 docker socket；GitHub runner 有 Docker，`HOSTNAME` 又不是容器 id。

另外有 6 个真实墙钟失败（本地 17:00 后）：`chatActions` 4、`chatCoverage` 1、`pageToday` 1。CI 在 UTC 09:42 未踩到；修完时区后会在 17:00 后 CST 暴露。

## 目标

`npm test` 不依赖宿主时区、运行时刻和 Docker 是否安装；CI 与本机任何时间跑都稳定。

## 方案

1. 在 `package.json` 的 `test` 脚本里固定 `TZ=Asia/Shanghai` 与 `DOCKER_SOCKET=/nonexistent`。
2. 对 3 个使用真实时钟的测试文件，用 Vitest 假 Date 固定在 `2026-12-17T10:30:00+08:00`，并把日期常量固定为 `2026-12-17`。
3. 不改生产代码、不改领域规则、不加依赖。

## 非目标

- 不把生产代码改成可注入时区；Docker 仍用 `TZ=Asia/Shanghai`。
- 不重构 AdminService 的 Docker 探测；测试只隔离 socket。
- 不改 CI workflow；CI 调用 `npm test`，脚本已经覆盖。

## 验收

- 22:00 CST、`TZ=UTC`、宿主有 Docker 的情况下，`npm test` 仍是 `667 passed | 1 skipped`。
- 3 个真实时钟测试在 17:00 后仍通过。
- `npm run typecheck` 通过。
- 新增测试文件通过，生产代码无改动。
