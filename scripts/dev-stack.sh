#!/usr/bin/env bash
# Levanta el stack de desarrollo dejando todo al día:
#  1. postgres + redis (esperando a que estén healthy)
#  2. migraciones pendientes de Prisma (migrate deploy: solo aplica, nunca resetea)
#  3. api/collab/compiler reconstruidos (la caché de Docker hace que sea rápido si no hay cambios)
#  4. paquetes compartidos compilados + Vite en modo dev
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f infra/docker/docker-compose.yml --env-file .env)

"${COMPOSE[@]}" up -d --wait postgres redis
bash scripts/with-local-db.sh pnpm --filter @localtex/db exec prisma migrate deploy
"${COMPOSE[@]}" up -d --build api collab compiler
pnpm --filter @localtex/shared-types --filter @localtex/api-client build
exec pnpm --filter @localtex/web dev
