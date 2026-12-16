#!/usr/bin/env bash
# 在 m4 上构建镜像 → 传到 m2 运行。m4 只构建，m2 只跑。
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="${IMAGE:-elastic-reminder:latest}"
BUILD_HOST="${BUILD_HOST:-m4-via-tailscale}"
BUILD_DIR="${BUILD_DIR:-~/build/elastic-reminder}"
RUN_HOST="${RUN_HOST:-m2-via-tailscale}"
RUN_DIR="${RUN_DIR:-~/apps/elastic-reminder}"

echo "== 同步源码到 ${BUILD_HOST}:${BUILD_DIR}"
ssh "$BUILD_HOST" "mkdir -p ${BUILD_DIR}"
rsync -az --delete \
  --exclude node_modules --exclude .git --exclude '*.db' --exclude '.env' \
  --exclude 'apps/*/dist' --exclude 'packages/*/dist' --exclude prebuilt \
  -e ssh ./ "${BUILD_HOST}:${BUILD_DIR}/"

echo "== 在 ${BUILD_HOST} 构建镜像（多阶段，前端也会重新编译）"
ssh "$BUILD_HOST" "export PATH=/opt/homebrew/bin:\$PATH; cd ${BUILD_DIR} && docker build -f Dockerfile -t ${IMAGE} ."

echo "== 镜像从 ${BUILD_HOST} 传到 ${RUN_HOST}"
# 两端都有 zstd 就用它：同一镜像比 gzip -1 少传约 30%。
if ssh "$BUILD_HOST" 'command -v zstd >/dev/null' && ssh "$RUN_HOST" 'command -v zstd >/dev/null'; then
  echo "   压缩：zstd -19"
  ssh "$BUILD_HOST" "export PATH=/opt/homebrew/bin:\$PATH; docker save ${IMAGE} | zstd -19 -T0 -q -c" \
    | ssh "$RUN_HOST" 'export PATH=/opt/homebrew/bin:$PATH; zstd -d -q -c | docker load'
else
  echo "   压缩：gzip -9（没装 zstd）"
  ssh "$BUILD_HOST" "export PATH=/opt/homebrew/bin:\$PATH; docker save ${IMAGE} | gzip -9" \
    | ssh "$RUN_HOST" 'export PATH=/opt/homebrew/bin:$PATH; gunzip | docker load'
fi

echo "== 清掉上一次构建留下的悬空镜像"
ssh "$RUN_HOST" 'export PATH=/opt/homebrew/bin:$PATH; docker image prune -f | tail -1'

echo "== 重启容器"
ssh "$RUN_HOST" "cd ${RUN_DIR} && export PATH=/opt/homebrew/bin:\$PATH && docker-compose up -d --force-recreate" 2>&1 | tail -1

echo "== 等健康检查"
for i in $(seq 1 40); do
  if ssh "$RUN_HOST" 'curl -fsS -m 3 http://127.0.0.1:8790/api/health' >/dev/null 2>&1; then
    echo "ok：${IMAGE} 已在 ${RUN_HOST} 上线"
    exit 0
  fi
  sleep 2
done
echo "容器没起来，去看 docker logs elastic-reminder" >&2
exit 1
