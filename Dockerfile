# 基础镜像默认走 Docker Hub；国内环境用 build arg 换成镜像站。
ARG NODE_IMAGE=node:22-bookworm-slim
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

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    ELASTIC_REMINDER_ALLOW_PUBLIC=1 \
    ELASTIC_REMINDER_DATA_DIR=/data
WORKDIR /app
# 节点按本地时间触发，镜像里要有 tzdata，配合 TZ 环境变量生效。
RUN apt-get update \
 && apt-get install -y --no-install-recommends tzdata \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm config set registry https://registry.npmmirror.com \
 && npm ci --omit=dev \
 && npm cache clean --force
COPY --from=build /app/packages/domain/dist packages/domain/dist
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
