#!/usr/bin/env bash
# Carga .env y reescribe DATABASE_URL para apuntar a "localhost" (en vez del
# hostname "postgres" de la red de Docker Compose), para poder ejecutar
# herramientas como `prisma migrate`/`prisma studio` desde el host contra el
# Postgres publicado en 127.0.0.1:${POSTGRES_PORT}.
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
source .env
set +a

export DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@localhost:${POSTGRES_PORT:-5432}/${POSTGRES_DB}"

exec "$@"
