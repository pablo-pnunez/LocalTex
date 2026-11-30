<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding/comando/logo-oscuro.svg">
    <img src="branding/comando/logo-claro.svg" alt="LocalTex" width="360">
  </picture>
</h1>

<p align="center">
  Alternativa open-source y autoalojable a <a href="https://www.overleaf.com/about/features-overview">Overleaf</a>:<br>
  escribe LaTeX en equipo, desde el navegador y en tu propio servidor, con Docker Compose.
</p>

![Editor de LocalTex en tema claro: un comentario, el cursor de otra persona en el código y la vista previa del PDF](docs/capturas/editor-claro.png)

## Características

- **Colaboración en tiempo real** con cursores en vivo y comentarios anclados al texto.
- **Modo revisión**: los cambios se guardan como sugerencias que se aceptan o rechazan.
- **Compilación** con pdfLaTeX, XeLaTeX o LuaLaTeX en un contenedor aislado, con vista previa del PDF.
- **SyncTeX** en los dos sentidos (Ctrl/Cmd + clic en el código, Ctrl/Cmd + doble clic en el PDF) y recuento de palabras.
- **Historial de versiones** automático y manual, con comparación y restauración.
- **Proyectos** con miniaturas, búsqueda y filtros, 4 plantillas (artículo, tesis, presentación y currículum) e importación y descarga en ZIP.
- **Permisos por proyecto** (propietario, editor y lector) con enlaces de invitación.
- **Administración** de cuentas y cuotas; acceso con contraseña o, si se configura, con Keycloak.
- **Tema claro y oscuro**.

## Capturas

### Proyectos

![Página de proyectos: botones de plantillas, importación de ZIP y miniaturas de cada documento](docs/capturas/proyectos.png)

### Revisión de cambios (tema oscuro)

![Editor en modo revisión con dos sugerencias pendientes de aceptar o rechazar](docs/capturas/editor-oscuro.png)

### Administración

![Página de administración con las cuotas por defecto y la lista de usuarios](docs/capturas/administracion.png)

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

Desde la carpeta donde hayas clonado el repositorio:

```bash
cp .env.example .env          # ajusta secretos y contraseñas antes de producción
pnpm install
pnpm docker:up -d             # construye y levanta web, api, collab, compiler, postgres y redis
```

La primera vez hay que preparar la base de datos y crear el primer administrador:

```bash
bash scripts/with-local-db.sh pnpm --filter @localtex/db exec prisma migrate deploy   # crea las tablas
pnpm --filter @localtex/db generate                                                   # genera el cliente de Prisma
pnpm db:seed                                                                          # registra las plantillas
pnpm admin:create tu@email.com "Tu Nombre"                                            # pide la contraseña
```

Después, entra con esa cuenta en la web:

- Web: http://localhost:5173
- API: http://localhost:4000/health
- Collab: http://localhost:4001/health

Para desarrollo con hot-reload en Docker (monta el `src` de api, collab y web):

```bash
docker compose -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.dev.yml --env-file .env up --build
```

La web queda en http://localhost:6001 (cambia el puerto con `WEB_DEV_PORT`). Los cambios en `packages/` o en las dependencias requieren volver a ejecutar el comando.

Para desarrollar solo el frontend con Vite (backend en Docker, sin el contenedor `web`):

```bash
pnpm dev:stack               # levanta postgres, redis, api, collab y compiler, recompila shared-types y api-client, y arranca Vite
```

Vite queda en http://localhost:6001 (Ctrl+C lo para; los contenedores siguen en segundo plano). No uses el puerto 6000: los navegadores lo bloquean (`ERR_UNSAFE_PORT`).

Para que la API acepte las peticiones de Vite, el `.env` debe incluir `CORS_ORIGINS=http://localhost:6001`.

Para parar y limpiar:

```bash
pnpm docker:down
```

## Seguridad y despliegue

Compilar LaTeX es ejecutar código de quien escribe el documento. Por eso:

- El contenedor `compiler` no recibe el `.env`, solo las variables que necesita (ver `docker-compose.yml`). No le añadas secretos.
- `latexmk` se ejecuta con `-norc`: los ficheros `latexmkrc` de un proyecto **se ignoran**.
- La API solo acepta del compilador ficheros que estén dentro del workspace del trabajo.
- Un documento malicioso sí puede ver los workspaces de otras compilaciones que sigan en el volumen compartido. No des acceso a personas en las que no confíes.

Antes de publicarlo:

- Cambia `POSTGRES_PASSWORD`, `JWT_SECRET` y `JWT_REFRESH_SECRET`.
- Pon delante un proxy con HTTPS (la cookie de sesión solo viaja por HTTPS) y define `TRUST_PROXY=1`.
- `WEB_URL` (y `CORS_ORIGINS`) deben ser las direcciones exactas desde las que se usa la web.
- Deja `BIND_ADDRESS=127.0.0.1` si el proxy está en el mismo servidor.

Los accesos fallidos se limitan a 10 por cuenta y 100 por dirección cada 15 minutos.

## Base de datos

```bash
pnpm db:migrate   # desarrollo: crea y aplica migraciones a partir de packages/db/prisma/schema.prisma
pnpm db:seed      # registra las plantillas (packages/templates/) en la tabla `templates`; idempotente
pnpm db:studio    # explorador visual de la base de datos
```

En una instalación en uso no ejecutes `db:migrate`. Tras actualizar el código, reconstruye con `pnpm docker:up -d` y aplica las migraciones pendientes:

```bash
bash scripts/with-local-db.sh pnpm --filter @localtex/db exec prisma migrate deploy
```

## Administradores

Cada usuario tiene un rol global, `user` (por defecto) o `admin`, independiente de sus roles en cada proyecto. Ser `admin` no da acceso a proyectos ajenos.

### Alta de usuarios

No hay registro público. Una cuenta se crea:

- **Por Keycloak**, automáticamente la primera vez que alguien entra (si está configurado).
- **Por un administrador**, desde Administración → Crear usuario. Sin contraseña, esa persona solo puede entrar por Keycloak, con el mismo email.

El primer administrador se crea en el servidor, con los contenedores levantados:

```bash
pnpm admin:create tu@email.com "Tu Nombre"   # cuenta nueva con contraseña
pnpm admin:set-role tu@email.com admin       # o ascender una cuenta existente (p.ej. de Keycloak)
```

`admin:set-role` con `user` retira el rol.

Desde **Administración** (en el panel de proyectos, visible solo para administradores) se puede:

- Ver las cuentas y desactivarlas o reactivarlas. Desactivar cierra sus sesiones y conserva sus proyectos. A un administrador hay que retirarle antes el rol.
- Crear cuentas. Las invitaciones a un proyecto solo sirven a quien ya tiene cuenta o puede entrar por Keycloak.
- Fijar cuotas de proyectos, almacenamiento y compilación, por defecto y por usuario. Sin configurarlas no hay límites propios.

### Cuotas

- Se aplican al propietario del proyecto, también cuando quien sube ficheros es un colaborador, y también a los administradores.
- El almacenamiento cuenta el contenido actual de los ficheros. No cuenta el historial de versiones ni lo que genera la compilación.
- Se comprueban al crear, subir, importar, sobrescribir o restaurar. La edición colaborativa en vivo no se bloquea, aunque suma consumo.
- Bajar un límite no borra nada: solo impide crecer.
- Compilaciones simultáneas: cuenta las que están en cola o ejecutándose en los proyectos del propietario. No incluye recuento de palabras ni SyncTeX.
- Segundos por compilación (1 a 3600): sustituye a `COMPILE_TIMEOUT_SECONDS`, al alza o a la baja. Sin cuota se usa esa variable. `COMPILE_MAX_CONCURRENCY` sigue siendo el máximo de todo el servidor.
- El control de peticiones simultáneas supone una única instancia de la API.

## Almacenamiento y ficheros huérfanos

Borrar un fichero, una carpeta o un proyecto elimina también su contenido en el almacenamiento, los snapshots de sus versiones y, en el caso del proyecto, sus PDF, miniaturas y workspaces de compilación. Los PDF y las miniaturas de compilaciones anteriores de un proyecto que sigue existiendo se conservan.

Las versiones anteriores de LocalTex no lo hacían. Para revisar lo que quedó, con los contenedores levantados (reconstrúyelos antes con `pnpm docker:up`):

```bash
pnpm admin:storage-orphans                # solo informa; --list muestra cada clave
pnpm admin:storage-orphans --quarantine   # mueve los huérfanos a _quarantine/<fecha>/
```

Antes de apartar nada, haz copia de seguridad del volumen `project-files` y de la base de datos. El script nunca borra: `--restore <fecha>` devuelve un lote a su sitio y, al terminar `--quarantine`, se indica cómo eliminarlo a mano. Si restauras una copia antigua de la base de datos, no ejecutes la limpieza: el contenido más reciente parecería huérfano.

## Estado del proyecto

- ✅ **Fase 0 — scaffolding**: monorepo, Docker Compose, healthchecks.
- ✅ **Fase 1 — MVP**: auth (login/refresh/logout), CRUD de proyectos y miembros/invitaciones, CRUD de ficheros (con subida de binarios), compilación LaTeX real (cola BullMQ + worker `latexmk` aislado + canal WS de estado) y vista previa de PDF. Verificado de extremo a extremo tanto por API como desde el navegador.
- ✅ **Fase 2 — Colaboración en tiempo real**: edición colaborativa con Yjs + Hocuspocus (autenticación por proyecto y rol en el propio handshake, viewers en modo solo-lectura a nivel de protocolo), cursores en vivo vía awareness, deshacer/rehacer colaborativo, y comentarios anclados con posiciones relativas de Yjs (sobreviven a ediciones concurrentes). La compilación ahora lee el contenido en vivo de los documentos Yjs. Verificado con dos usuarios simultáneos editando el mismo fichero.
- ✅ **Fase 3 — Historial de versiones y plantillas**: snapshots automáticos (barrido periódico sobre los Y.Doc modificados) + versiones manuales con nombre + diff (`diff-match-patch`) + restaurar de forma no destructiva (el restore crea una nueva versión, nunca borra historial). 4 plantillas (artículo, tesis multi-fichero, CV, presentación Beamer) con galería en el dashboard y flujo "crear proyecto desde plantilla". Verificado de extremo a extremo por API y en el navegador.
- ✅ **Fase 4 — Pulido**: modal de ajustes del proyecto (renombrar, borrar con confirmación, listar/gestionar miembros y sus roles, generar enlaces de invitación con "Copiar"), flujo de aceptar invitación (`/join/:token`, con redirección al login preservando el destino), y sustitución de `window.prompt`/`confirm`/`alert` por diálogos propios en toda la app. Verificado en el navegador.
