# Build context: raíz del monorepo (ver docker-compose.yml -> build.context: ../..)
FROM node:20-alpine AS base

RUN apk add --no-cache libc6-compat openssl
WORKDIR /repo
EXPOSE 4000

# wget y no node: arrancar Node cada 10 s cuesta CPU en un servidor pequeño.
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
  CMD wget -qO /dev/null http://127.0.0.1:4000/health || exit 1

# Etapa de compilación. docker-compose.dev.yml se queda en ella (tiene pnpm).
FROM base AS build
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
COPY . .
# Solo lo que usa este servicio, sin las dependencias de la web y los demás.
RUN pnpm install --frozen-lockfile --filter "@localtex/api..."
RUN pnpm --filter "@localtex/api..." run build

# Imagen final: sin la caché de paquetes de pnpm.
FROM base
COPY --from=build /repo /repo
WORKDIR /repo/apps/api
ENV NODE_ENV=production
# node directamente: con "pnpm start" quedaba un segundo proceso Node solo para lanzarlo.
CMD ["node", "dist/index.js"]
