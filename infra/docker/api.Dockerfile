# Build context: raíz del monorepo (ver docker-compose.yml -> build.context: ../..)
FROM node:20-alpine

RUN apk add --no-cache libc6-compat openssl
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

WORKDIR /repo
COPY . .

RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@localtex/api...

WORKDIR /repo/apps/api
ENV NODE_ENV=production
EXPOSE 4000

HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
  CMD node -e "require('http').get('http://127.0.0.1:4000/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["pnpm", "start"]
