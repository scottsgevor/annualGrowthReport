#!/usr/bin/env bash
# systemd timer 入口：同一时间只跑一份备份，容器内用在线 backup API 写宿主机 ./backups
set -euo pipefail
cd "$(dirname "$0")/.."

exec 9>/tmp/annual-report-db-backup.lock
if ! flock -n 9; then
  echo "已有备份任务在运行，跳过本次"
  exit 0
fi

docker compose exec -T app node scripts/backup-db.js
