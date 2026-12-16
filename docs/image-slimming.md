# 镜像瘦身：实测数据与取舍

构建机与运行机都是 linux/arm64，数字来自 `m4-via-tailscale` 上的真实构建与 `docker run`。

## 结论

镜像里绝大部分体积是 Node 运行时本身：底座层加节点二进制就是 166–252 MB，业务代码和依赖加起来不到 35 MB。所以顺序是：**先换底座，再砍依赖，最后才考虑打包**。

| 方案 | 实际占盘 `du /` | `docker images` | `docker save` | `gzip -1`（旧传法） | `zstd -19`（新传法） |
| --- | --- | --- | --- | --- | --- |
| 改造前：bookworm-slim + 全量生产依赖 | 294 MB | 571 MB | 259 MB | 93.7 MB | 60.5 MB |
| 只砍依赖，底座仍用 bookworm-slim | 264 MB | — | 257 MB | 91.6 MB | 58.5 MB |
| **本轮采用：alpine + 只装服务端依赖 + 删 npm** | **173 MB** | **377 MB** | **171 MB** | **70.4 MB** | **49.3 MB** |
| 试验：alpine + esbuild 打成单文件（未采用） | 145 MB | 343 MB | 167 MB | 66.2 MB | 45.1 MB |

本轮采用的方案：占盘 −41%，每次部署要传的量从 93.7 MB 降到 49.3 MB（−47%）。

只砍依赖、不换底座几乎没用（−10%），因为 `node:22-bookworm-slim` 自己就占 252 MB。

## 三处改动分别值多少

1. **底座换 `node:22-alpine`**：252 MB → 166 MB，省 86 MB，是最大的一笔。代价是 musl libc，已验证：`node:sqlite` 能用、`TZ=Asia/Shanghai` 生效、HTTPS 到 DeepSeek 和镜像站都通。
2. **生产依赖只装服务端 workspace**：`npm ci --omit=dev` 会把前端 workspace 的 `react`/`react-dom` 也装进运行时（约 8 MB，服务端根本不 import）。改成 `npm ci --omit=dev --workspace @elastic-reminder/server --workspace @elastic-reminder/domain`，`node_modules` 从 39 MB 降到 31 MB。
3. **删掉镜像里的 npm / npx / yarn / corepack**：约 23 MB。镜像入口是 `node apps/server/dist/index.js`，运维面板调的是 Docker Engine API，都不经过 npm。

顺带去掉的还有 `apt-get install tzdata`：alpine 里没有 `/usr/share/zoneinfo`，但 Node 自带 ICU，`TZ` 环境变量照样生效（`Asia/Shanghai` 与 `America/New_York` 都验证过）。原来的 `apt-get` 层只占 28 KB，去掉主要是少一次联网。

## 为什么没采用「打成单文件」

用 esbuild 把服务端连同依赖打成一个 `bundle.js`（2.7 MB），运行时完全不需要 `node_modules`，占盘能到 145 MB。实测能跑：健康检查、首页、任务接口、AI 推荐链路（拿假 key 打到 DeepSeek 拿回 401 都正常）。

但相比上一档只再省 28 MB 占盘、4 MB 传输，代价是要处理三处路径耦合：`config.ts` 用 `import.meta.url` 推 `apps/web/dist`（得改成 `ELASTIC_REMINDER_WEB_DIST` 环境变量）、运维面板读版本号用的 `../../package.json`、以及 `Dockerfile.fast` 依赖的目录布局。收益不抵复杂度，所以没进仓库。

真要再往下压，还有两条更彻底的路，都不建议现在做：

- 自建底座：`alpine` + 官方 node 二进制 + `libstdc++`/`libgcc`，能到约 140 MB，但要自己跟 Node 安全更新。
- distroless / `node:22-alpine` 换 small-icu 重编译：省 20–30 MB，代价是时区和 Intl 行为要重新验证。

## 传输侧：zstd 比 gzip -1 省三成

`scripts/deploy-image.sh` 原来用 `docker save | gzip -1`。同一镜像 `gzip -9` 是 63.8 MB，`zstd -19 -T0` 是 49.3 MB，压缩耗时 11 秒。脚本现在两端都探测 `zstd`，有就用，没有退回 `gzip -9`。

传输完顺手 `docker image prune -f`：反复用 `Dockerfile.fast` 增量构建会在运行机上堆悬空镜像，实测 m2 上堆了 36 个、可回收 9.2 GB，比镜像本身的优化空间大得多。

## 兼容性验证

新底座换掉了 libc 和基础系统包，验证过的点：

- `node:sqlite`（`DatabaseSync` + WAL）可读写，`/data` 下 `elastic-reminder.db`、`ack-secret`、`review-runs.json` 都正常生成。
- `TZ=Asia/Shanghai` 下 `Date` 输出 `GMT+0800`，跨时区（`America/New_York`）也正确。
- HTTPS 出站正常：`api.deepseek.com` 拿回 401（说明 TLS 与 CA 都在），`registry.npmmirror.com` 200。
- 首页、`/api/tasks`、`/sw.js`（PWA）都 200；`/api/advisor/draw` 打真实上游链路能拿到 DeepSeek 的错误响应。
- 运维面板 `GET /api/admin/overview` 版本号仍是 `0.1.0`，与线上一致。
- `Dockerfile.fast` 依赖 `/app` 下的目录布局，新镜像布局没变，实测在其上增量构建通过（171.5 MB，健康检查正常）。

## 线上结果

2026-12-16 用 `scripts/deploy-image.sh` 部署到 m2，旧镜像留了回滚点：

- `docker images`：280 MB → 187 MB（同一口径，−33%）。
- 数据无变化：tasks 53 / entries 105 / done 62，`dbBytes` 151552，与部署前一致。
- 健康检查通过，首页与 `/sw.js` 200，运维面板能读到容器状态（docker socket 正常）。
- 部署后 `docker image prune -f` 回收 1.5 GB 悬空镜像。

回滚：`docker tag elastic-reminder:prev elastic-reminder:latest && docker-compose up -d --force-recreate`（在 m2 的 `~/apps/elastic-reminder` 下执行）。

## 复现

```bash
# 看真实占盘（比 docker images 显示的数字可靠）
docker run --rm --entrypoint sh elastic-reminder:latest -c 'du -sh /'

# 看分层，找异常大的层
docker history --format '{{.Size}}\t{{.CreatedBy}}' elastic-reminder:latest | head -12

# 三种传输体积
docker save elastic-reminder:latest | gzip -1 | wc -c
docker save elastic-reminder:latest | gzip -9 | wc -c
docker save elastic-reminder:latest | zstd -19 -T0 -q -c | wc -c
```

`docker images` 的 SIZE 列和 `docker image inspect .Size`、容器内 `du` 三者口径不同（同一镜像分别是 571 MB / 259 MB / 294 MB），做对比时固定用一个口径，本文占盘列统一用容器内 `du -sh /`。
