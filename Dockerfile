# 基础镜像默认 alpine：比 bookworm-slim 小 86MB，node:sqlite 和 TZ 都能用。
# 国内环境拉不动 Docker Hub 时，用 build arg 换成镜像站的同名 tag。
ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# 国内网络拉不动 registry.npmjs.org，构建期固定用 npmmirror。
RUN npm config set registry https://registry.npmmirror.com && npm ci

FROM deps AS build
COPY . .
RUN npm run build -w @elastic-reminder/domain \
 && npm run build -w @elastic-reminder/server \
 && npm run build -w @elastic-reminder/web

# 生产依赖只装服务端和领域包：前端 workspace 的 react / react-dom 运行时用不到，
# 全量 npm ci --omit=dev 会多带约 8MB。
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm config set registry https://registry.npmmirror.com \
 && npm ci --omit=dev --workspace @elastic-reminder/server --workspace @elastic-reminder/domain \
 && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    ELASTIC_REMINDER_ALLOW_PUBLIC=1 \
    ELASTIC_REMINDER_DATA_DIR=/data
WORKDIR /app
# 运行时用不到 npm / npx / yarn / corepack，删掉省约 23MB；启动入口不依赖它们。
# 时区不用装 tzdata：Node 自带 ICU，容器里 TZ=Asia/Shanghai 直接生效。
RUN rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/lib/node_modules/corepack \
           /opt/yarn-v1.22.22 \
           /usr/local/bin/npm /usr/local/bin/npx \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/corepack
COPY package.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=build /app/packages/domain/dist packages/domain/dist
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
