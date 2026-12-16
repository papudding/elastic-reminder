#!/usr/bin/env bash
# 把当前代码同步到远程主机并重建容器。
# 用法：scripts/deploy.sh [host]（默认 m2-via-tailscale）
set -euo pipefail

HOST="${1:-m2-via-tailscale}"
REMOTE="~/apps/elastic-reminder"
# 容器端口映射在宿主机回环上，从远端本机查即可；不写死任何内网地址。
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8790/api/health}"

echo "== 构建"
npm run build

echo "== 同步源码（保留 .env、排除构建产物）"
rsync -azc --delete \
  --exclude node_modules --exclude .git --exclude '*.db' \
  --exclude '.env' --exclude prebuilt \
  -e ssh . "$HOST:$REMOTE/"

echo "== 远程增量构建"
ssh "$HOST" "cd $REMOTE && rm -rf prebuilt && mkdir -p prebuilt \
  && cp -R apps/server/dist prebuilt/server \
  && cp -R apps/web/dist prebuilt/web \
  && cp -R packages/domain/dist prebuilt/domain \
  && export PATH=/opt/homebrew/bin:\$PATH \
  && docker build -q -f Dockerfile.fast -t elastic-reminder:latest . \
  && docker image prune -f >/dev/null \
  && docker-compose up -d --force-recreate"

echo "== 等健康检查"
for i in $(seq 1 20); do
  if ssh "$HOST" "curl -fsS -m 3 ${HEALTH_URL}" >/dev/null 2>&1; then
    echo "ok：容器已恢复"
    exit 0
  fi
  sleep 1
done
echo "健康检查没通过，去运维页看日志" >&2
exit 1
