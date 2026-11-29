# LocalTex

Alternativa open-source y autoalojable a [Overleaf](https://www.overleaf.com/about/features-overview): compilación de LaTeX, proyectos, plantillas, control de cambios, comentarios y colaboración en tiempo real con múltiples usuarios — desplegable localmente con Docker Compose.

## Arquitectura

Monorepo pnpm + Turborepo con 4 servicios y un paquete de base de datos compartido:

| Carpeta | Servicio | Rol |
|---|---|---|
| `apps/web` | Frontend | React + Vite: editor, visor PDF, gestión de proyectos |
| `apps/api` | Backend REST | Fastify: auth, proyectos, ficheros, comentarios, versiones, plantillas, orquestación de compilación |
| `apps/collab` | Colaboración | Servidor Yjs (Hocuspocus): edición en tiempo real + cursores en vivo |
| `apps/compiler` | Compilador LaTeX | Worker aislado (TeX Live) que consume jobs de una cola Redis/BullMQ |
| `packages/db` | Prisma + Postgres | Esquema y cliente compartido por `api` y `collab` |
| `packages/shared-types` | Tipos compartidos | DTOs (Zod) y eventos WebSocket usados por todos los servicios |
| `packages/config` | Config compartida | `tsconfig` y `eslint` base |

## Requisitos

- Docker con el plugin Compose
- Node.js 20+ y pnpm (`corepack enable` instala la versión de pnpm del proyecto)

## Arranque rápido

```bash
cd LocalTex                  # la carpeta donde hayas clonado el repositorio
cp .env.example .env        # ajusta secretos/contraseñas antes de producción
pnpm install
pnpm docker:up               # docker compose up --build (api, collab, compiler, web, postgres, redis)
```

Una vez arriba:
- Web: http://localhost:5173
- API: http://localhost:4000/health
- Collab: http://localhost:4001/health

Para desarrollo con hot-reload (monta el código fuente en los contenedores):

```bash
docker compose -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.dev.yml --env-file .env up --build
```

Para desarrollar solo el frontend con Vite (backend en Docker, sin el contenedor `web`):

```bash
pnpm dev:stack               # levanta postgres, redis, api, collab y compiler, recompila shared-types y api-client, y arranca Vite
```

Vite queda en http://localhost:6001 (Ctrl+C lo para; los contenedores siguen en segundo plano). No uses el puerto 6000: los navegadores lo bloquean (`ERR_UNSAFE_PORT`).

Para parar y limpiar:

```bash
pnpm docker:down
```

## Base de datos

```bash
pnpm db:migrate   # crea/aplica migraciones de packages/db/prisma/schema.prisma
pnpm db:seed      # registra las plantillas (packages/templates/) en la tabla `templates` — idempotente, ejecútalo tras cada `db:migrate` en una instalación nueva
pnpm db:studio    # explorador visual de la base de datos
```

## Administradores

Cada usuario tiene un rol global, `user` (por defecto) o `admin`, independiente de sus roles en cada proyecto. Ser `admin` no da acceso a proyectos ajenos.

Para nombrar al primer administrador, regístrate desde la web y ejecuta en el servidor, con los contenedores levantados:

```bash
pnpm admin:set-role tu@email.com admin
```

El mismo comando con `user` retira el rol.

## Estado del proyecto

- ✅ **Fase 0 — scaffolding**: monorepo, Docker Compose, healthchecks.
- ✅ **Fase 1 — MVP**: auth (registro/login/refresh/logout), CRUD de proyectos y miembros/invitaciones, CRUD de ficheros (con subida de binarios), compilación LaTeX real (cola BullMQ + worker `latexmk` aislado + canal WS de estado) y vista previa de PDF. Verificado de extremo a extremo tanto por API como desde el navegador.
- ✅ **Fase 2 — Colaboración en tiempo real**: edición colaborativa con Yjs + Hocuspocus (autenticación por proyecto y rol en el propio handshake, viewers en modo solo-lectura a nivel de protocolo), cursores en vivo vía awareness, deshacer/rehacer colaborativo, y comentarios anclados con posiciones relativas de Yjs (sobreviven a ediciones concurrentes). La compilación ahora lee el contenido en vivo de los documentos Yjs. Verificado con dos usuarios simultáneos editando el mismo fichero.
- ✅ **Fase 3 — Historial de versiones y plantillas**: snapshots automáticos (barrido periódico sobre los Y.Doc modificados) + versiones manuales con nombre + diff (`diff-match-patch`) + restaurar de forma no destructiva (el restore crea una nueva versión, nunca borra historial). 4 plantillas (artículo, tesis multi-fichero, CV, presentación Beamer) con galería en el dashboard y flujo "crear proyecto desde plantilla". Verificado de extremo a extremo por API y en el navegador.
- ✅ **Fase 4 — Pulido**: modal de ajustes del proyecto (renombrar, borrar con confirmación, listar/gestionar miembros y sus roles, generar enlaces de invitación con "Copiar"), flujo de aceptar invitación (`/join/:token`, con redirección a login/registro preservando el destino), y sustitución de `window.prompt`/`confirm`/`alert` por diálogos propios en toda la app. Verificado en el navegador.
