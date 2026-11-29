# Build context: raíz del monorepo (ver docker-compose.yml -> build.context: ../..)
# Base con TeX Live completo (mismo enfoque que el "clsi" de Overleaf), sobre la
# que instalamos Node.js solo para ejecutar el worker que orquesta latexmk.
FROM texlive/texlive:latest

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates gosu \
  && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
  && apt-get install -y --no-install-recommends nodejs \
  && apt-get clean && rm -rf /var/lib/apt/lists/*

# El contenedor corre con filesystem de solo lectura (ver read_only en
# docker-compose.yml) como usuario no-root, así que corepack no puede
# descargar pnpm en tiempo de ejecución. Lo fijamos ahora, en build (como
# root, con permiso de escritura), en una ruta persistida en la imagen que
# luego solo se LEE en runtime — nunca se vuelve a escribir.
ENV COREPACK_HOME=/opt/corepack-cache
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

# Usuario no-root para ejecutar la compilación de LaTeX de los usuarios
# (contenido no confiable). El proceso Node arranca como root solo para
# preparar el entorno y cede el control de forma explícita si hiciera falta.
RUN useradd --create-home --uid 10001 compiler

WORKDIR /repo
COPY . .

RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@localtex/compiler...

RUN mkdir -p /workspaces \
  && chown -R compiler:compiler /workspaces /repo/apps/compiler "$COREPACK_HOME"

WORKDIR /repo/apps/compiler
ENV NODE_ENV=production
USER compiler

HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
  CMD node dist/check-heartbeat.js || exit 1

CMD ["pnpm", "start"]
