# AGENTS.md

Convenciones y flujo de trabajo para cualquier agente que trabaje en este repositorio.

## Qué es este proyecto

**AnotaBot IA**: bot de Telegram que recibe peticiones de clientes, las resume con IA y las convierte en tareas confirmadas en un panel web Angular. Un solo bot atiende a varios clientes mediante una allow-list de chats vinculados a proyectos.

## Estructura

```
apps/api/         Fastify, Bot API de Telegram, adaptadores IA, Prisma
apps/web/         Angular standalone + signals + SCSS
packages/shared/  Esquemas Zod, DTOs y tipos
scripts/          Utilidades del monorepo
deploy/           Caddy, backups y runbook de Hetzner
specs/features/   Specs funcionales
specs/api/        Contratos HTTP
specs/data/       Modelo de datos
.opencode/        Comandos y skills SDD
```

## Stack y decisiones

- Node.js 22, TypeScript estricto, pnpm workspaces.
- Backend Fastify + Zod + Prisma; SQLite en desarrollo y MVP.
- Bot sobre la Bot API de Telegram con cliente propio: long polling en local, webhook con `secret_token` en producción.
- IA detrás de la interfaz `RequestSummarizer`; DeepSeek por defecto, OpenAI y Gemini intercambiables por entorno.
- Frontend Angular standalone con signals y SCSS propio (sin Angular Material).
- Tests con Vitest; en el frontend se ejecutan con el builder `@angular/build:unit-test`.

## Comandos

```bash
pnpm install
pnpm dev                       # API en watch
pnpm build                     # verificación de build
pnpm test
pnpm check                     # typecheck estricto
pnpm db:migrate                # prisma migrate dev
pnpm db:deploy                 # migraciones pendientes
pnpm db:seed
pnpm db:studio
pnpm telegram:webhook
pnpm telegram:webhook:delete
```

Los scripts de base de datos cargan `.env` de la raíz mediante `scripts/run-with-env.mjs`. No ejecutes Prisma sin ese entorno.

## Flujo de trabajo SDD

### Estado de las specs

`draft` → `review` → `approved` → `implemented` (campo `status` del frontmatter).

### 1. Especificar

- Crea el archivo en `specs/<tipo>/` con nombre en kebab-case.
- Usa `specs/_template.md` y sigue `.opencode/skill/spec-writing/SKILL.md`.
- Una spec = una responsabilidad; criterios en formato "Dado X, cuando Y, entonces Z".
- Frontmatter obligatorio: `id`, `title`, `status`, `created`, `updated`, `owner`.

### 2. Revisar

- Verifica criterios testeables, casos de error y alcance definido.
- No implementes una spec que no esté en `approved`.

### 3. Implementar

- Lee la spec completa y confirma que está `approved`.
- Referencia cada criterio (`AC-x`, `CE-x`) en el código o en los tests.
- Genera al menos un test por criterio de aceptación y por caso de error.
- Reporta cobertura: criterios cubiertos, casos de error cubiertos y pendientes.

## Convenciones de backend

- Flujo `route → service → repository`; sin lógica de negocio en handlers.
- Todo input externo (HTTP, Telegram, IA) se valida con Zod en el borde.
- La salida de IA se valida antes de persistir; nunca se confía en el JSON del modelo.
- Errores HTTP con código y mensaje estables; sin filtrar detalles internos.
- Configuración solo por entorno; nada de secretos en código.
- Migraciones Prisma versionadas; prohibido `db push` en producción.
- SQLite no tiene enums nativos: se guardan como `TEXT` y se validan con Zod antes de escribir.
- Un cliente puede tener varios `TelegramChat`; cada chat mantiene su conversación y el chat principal recibe las notificaciones.

## Convenciones de frontend

- Componentes standalone; estado con signals; sin `NgModule`.
- Acceso a API a través de servicios tipados; DTOs alineados con `packages/shared`.
- Guards e interceptores para sesión y errores.
- Formularios reactivos con validación alineada a los esquemas Zod.
- Estilos con SCSS y variables globales; sin dependencias de UI externas.
- UI en español, accesible por teclado y con estados de carga, vacío y error.

## Convenciones compartidas

- Nombres de código en inglés; textos de interfaz y mensajes del bot en español.
- Sin `any` salvo justificación documentada.
- Sin comentarios superfluos; comentarios en español solo cuando aporten valor.
- Sin duplicación: extraer a `packages/shared` lo que usen API y web.

## Testing

- Unitarios: casos de uso, adaptadores IA y utilidades de agrupación.
- Integración: endpoints con SQLite temporal y migraciones aplicadas.
- Frontend: componentes y servicios críticos con TestBed.
- Telegram y proveedores IA se mockean; ningún test llama a servicios reales.

## Seguridad

- Allow-list de chats; rechazo silencioso de chats desconocidos.
- Idempotencia por `update_id` y `secret_token` en el webhook.
- JWT en cookie `httpOnly` y `SameSite=Strict`; rate limit en login.
- Prompt injection: el contenido del cliente se delimita y se trata como dato.
- No commitees secretos. Usa `.env.example`.
- Valida y limita el tamaño de toda entrada antes de procesarla.

## Git

- Los agentes **nunca** commitean ni hacen push. Los commits los realiza el mantenedor.
- No uses `git add -A` ni `git stash`.

## Antes de terminar

- Ejecuta `pnpm test` y `pnpm check` en las apps afectadas.
- Si tocas el frontend, confirma que `pnpm build` termina sin errores.
- Actualiza `README.md` y este archivo ante cualquier cambio relevante de arquitectura.
