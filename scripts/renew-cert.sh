#!/usr/bin/env bash
# 每日检查并续期 clab.foliagepeer.cn 证书；续期后平滑 reload nginx。
set -euo pipefail
cd "$(dirname "$0")/.."

exec 9>/run/lock/annual-report-cert-renew.lock
flock -n 9 || exit 0

docker compose --profile acme run --rm -T acme --cron

if docker exec report-nginx true 2>/dev/null; then
  docker exec report-nginx nginx -t
  docker exec report-nginx nginx -s reload
fi
