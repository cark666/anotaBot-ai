#!/bin/sh
set -eu
umask 077

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

cd "$(dirname "$0")/.."
mkdir -p backups

STAMP="$(date +%Y%m%d-%H%M%S)"
REMOTE_FILE="/data/backup-${STAMP}.db"
LOCAL_FILE="backups/app-${STAMP}.db"

docker compose -f "$COMPOSE_FILE" exec -T app \
  sqlite3 /data/app.db ".backup '${REMOTE_FILE}'"

CONTAINER_ID="$(docker compose -f "$COMPOSE_FILE" ps -q app)"
docker cp "${CONTAINER_ID}:${REMOTE_FILE}" "$LOCAL_FILE"
chmod 600 "$LOCAL_FILE"
docker compose -f "$COMPOSE_FILE" exec -T app rm -f "$REMOTE_FILE"

find backups -type f -name 'app-*.db' -mtime "+${RETENTION_DAYS}" -delete

echo "Backup creado: $LOCAL_FILE"
