# Build context: raíz del monorepo (ver docker-compose.yml -> build.context: ../..)
# El worker se compila aparte: la imagen final solo añade a TeX Live el binario
# de Node (que lo ejecuta), el worker y sus dependencias de producción.
FROM node:20-bookworm-slim AS pnpm
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /repo
COPY . .

FROM pnpm AS build
RUN pnpm install --frozen-lockfile --filter "@localtex/compiler..."
RUN pnpm --filter "@localtex/compiler..." run build

FROM pnpm AS app
RUN pnpm install --frozen-lockfile --prod --filter "@localtex/compiler..."
COPY --from=build /repo/apps/compiler/dist apps/compiler/dist
COPY --from=build /repo/packages/shared-types/dist packages/shared-types/dist

# Base con TeX Live completo (mismo enfoque que el "clsi" de Overleaf).
FROM texlive/texlive:latest

# Usuario no-root para ejecutar la compilación de LaTeX de los usuarios
# (contenido no confiable).
RUN useradd --create-home --uid 10001 compiler

# Cada compilación estrena HOME (su workspace): las cachés de fuentes tienen que
# venir hechas en la imagen o se regeneran en cada compilación.
# XeLaTeX: la de fontconfig que trae la imagen base se da por caducada, porque
# las capas no conservan las fracciones de segundo de las fechas de las carpetas.
RUN fc-cache -f
# LuaLaTeX: luaotfload solo lee su índice de una caché en la que pueda escribir.
# Se genera aquí un HOME que el worker copia a cada workspace (lualatex-cache.ts)
# compilando un documento con las fuentes por defecto.
RUN mkdir -p /opt/localtex/lualatex-home /tmp/warmup \
  && cd /tmp/warmup \
  && printf '%s\n' '\documentclass{article}' '\usepackage{fontspec,unicode-math}' \
    '\begin{document}' 'a \textbf{b \textit{c}} \textit{d} \textsf{e} \texttt{f} $x$' '\end{document}' > warmup.tex \
  && chown compiler:compiler /opt/localtex/lualatex-home /tmp/warmup \
  && setpriv --reuid=compiler --regid=compiler --clear-groups env HOME=/opt/localtex/lualatex-home lualatex -interaction=batchmode -halt-on-error warmup.tex \
  && test -n "$(find /opt/localtex/lualatex-home -name 'luaotfload-names*')" \
  && chown -R root:root /opt/localtex/lualatex-home \
  && rm -rf /tmp/warmup

# El volumen compartido con la API toma de aquí su propietario al crearse.
RUN mkdir -p /workspaces && chown compiler:compiler /workspaces

COPY --from=pnpm /usr/local/bin/node /usr/local/bin/node
COPY --from=app /repo /repo

WORKDIR /repo/apps/compiler
ENV NODE_ENV=production
USER compiler

# El worker actualiza este fichero cada pocos segundos (ver heartbeat.ts): sano
# si se ha tocado en los últimos 15 s. Sin arrancar Node en cada comprobación.
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
  CMD find "${HEARTBEAT_FILE:-/tmp/compiler-heartbeat}" -mmin -0.25 | grep -q . || exit 1

CMD ["node", "dist/index.js"]
