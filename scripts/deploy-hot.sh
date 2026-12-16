#!/usr/bin/env bash
# 结论：镜像内 COPY 在 virtiofs 上会报 max depth exceeded，
# 所以部署改成：远端 rsync 源码 + 本地构建产物 docker cp 进容器再重启。
set -euo pipefail
HOST="${1:-m2-via-tailscale}"
REMOTE="~/apps/elastic-reminder"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8790/api/health}"
npm run build
rsync -azc --delete --exclude node_modules --exclude .git --exclude '*.db' --exclude '.env' --exclude prebuilt -e ssh . "$HOST:$REMOTE/"
ssh "$HOST" "export PATH=/opt/homebrew/bin:\$PATH; cd $REMOTE \
  && docker cp apps/server/dist/. elastic-reminder:/app/apps/server/dist/ \
  && docker cp apps/web/dist/. elastic-reminder:/app/apps/web/dist/ \
  && docker cp packages/domain/dist/. elastic-reminder:/app/packages/domain/dist/ \
  && docker restart elastic-reminder >/dev/null"
for i in $(seq 1 20); do
  if ssh "$HOST" "curl -fsS -m 3 ${HEALTH_URL}" >/dev/null 2>&1; then echo "ok：容器已恢复（热更新）"; exit 0; fi
  sleep 1
done
echo "健康检查失败"; exit 1
