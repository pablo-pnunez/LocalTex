# Build context: raíz del monorepo (ver docker-compose.yml -> build.context: ../..)
FROM node:20-alpine AS build

RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /repo
COPY . .

# Variables VITE_* deben estar presentes en build time (se hornean en el bundle estático).
ARG VITE_API_URL
ARG VITE_COLLAB_URL
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_COLLAB_URL=${VITE_COLLAB_URL}

RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@localtex/web...

FROM nginx:1.27-alpine AS runtime
RUN apk add --no-cache curl
COPY infra/docker/web.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
  CMD curl -fsS http://127.0.0.1:80/health || exit 1
