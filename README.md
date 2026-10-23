# AnotaBot IA

Bot de Telegram que recibe las peticiones de un cliente, las resume con IA y las convierte en tareas confirmadas dentro de un panel web.

## El problema

Gestionar cambios de una web por chat implica leer mensajes dispersos, interpretarlos y recordar qué se prometió. Este proyecto centraliza ese flujo:

1. El cliente escribe al bot de Telegram.
2. La IA agrupa y resume la petición en una tarea estructurada.
3. El cliente confirma el resumen con un botón.
4. La tarea aparece en el panel y su estado se le puede notificar.

## Funcionalidades del MVP

- **Recepción por Telegram** con allow-list por chat: cada cliente puede tener varios chats privados y solo los registrados pueden crear peticiones.
- **Resumen al finalizar**: el cliente escribe libremente y envía `/listo`; la IA prepara el resumen y lo envía a tu bandeja.
- **Revisión humana** en el panel o desde Telegram: crear la tarea, pedir más información o descartar.
- **Preguntas al cliente** desde el panel: el bot las envía y la respuesta regenera el resumen.
- **Autorizaciones**: si escribe alguien desconocido, aparece una solicitud para vincularlo a un cliente existente o crear uno nuevo.
- **Panel Angular** con bandeja, filtros, tareas, clientes y autorizaciones.
- **Notificaciones** al chat principal del cliente cuando cambia el estado de su tarea.
- **Trazabilidad**: mensajes originales con su autor, resumen generado y auditoría de cambios.

## Arquitectura

```
Telegram  ──►  apps/api (Bot API)
                    │
                    ├── Adaptador IA (DeepSeek | OpenAI | Gemini)
                    ├── Casos de uso + Zod
                    └── Prisma ──► SQLite
                                   ▲
apps/web (Angular) ─── REST ───────┘
          ▲
packages/shared (esquemas Zod y tipos)
```

Monorepo con pnpm workspaces. El bot y la API comparten proceso para simplificar el despliegue; el frontend es una SPA independiente.

## Stack

| Capa | Tecnología |
|---|---|
| Runtime | Node.js 22 LTS + TypeScript estricto |
| Backend | Fastify + Zod + Prisma |
| Bot | Cliente propio sobre la Bot API de Telegram |
| IA | Adaptador multi-proveedor, DeepSeek por defecto |
| Base de datos | SQLite (migrable a PostgreSQL) |
| Frontend | Angular 20 standalone + signals + SCSS |
| Tests | Vitest |
| Monorepo | pnpm workspaces |

## Estructura

```
apps/
  api/            API REST, bot de Telegram, adaptadores IA, Prisma
  web/            Panel Angular
packages/
  shared/         Esquemas Zod, DTOs y tipos de dominio
scripts/          Utilidades del monorepo
specs/
  features/       Comportamiento funcional
  api/            Contratos HTTP
  data/           Modelo de datos
```

## Requisitos

- Node.js 22 o superior
- pnpm 9 o superior
- Token de bot de Telegram ([BotFather](https://t.me/BotFather))
- Clave de API del proveedor de IA elegido

## Puesta en marcha

```bash
pnpm install
cp .env.example .env        # completar tokens y secretos
pnpm db:migrate             # aplica migraciones sobre SQLite
pnpm db:seed                # crea usuarios, clientes y tareas de ejemplo
pnpm dev                    # arranca API y panel
```

- API: `http://localhost:3000` (`GET /health`)
- Panel: `http://localhost:4200`

El panel usa un proxy de desarrollo hacia la API. El login inicial sale de `ADMIN_EMAIL` y `ADMIN_PASSWORD`.

Los scripts cargan `.env` desde la raíz. `pnpm db:seed` usa `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `MEMBER_EMAIL` y `MEMBER_PASSWORD`.

En local se usa long polling para Telegram. En producción, webhook con `secret_token` sobre HTTPS.

El bot solo arranca si `TELEGRAM_BOT_TOKEN` y `AI_API_KEY` están definidos. Sin ellos, la API y el panel funcionan con normalidad.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | API y panel en modo watch |
| `pnpm test` | Tests de todos los paquetes |
| `pnpm check` | Typecheck estricto |
| `pnpm build` | Verificación de build |
| `pnpm db:migrate` | Crea y aplica migraciones en desarrollo |
| `pnpm db:deploy` | Aplica migraciones pendientes |
| `pnpm db:seed` | Datos de ejemplo idempotentes |
| `pnpm db:studio` | Prisma Studio |
| `pnpm telegram:webhook` | Registra el webhook en Telegram |
| `pnpm telegram:webhook:delete` | Elimina el webhook |

## Docker

### Local

```bash
docker compose up --build -d
docker compose exec app pnpm --filter @anotabot/api db:seed
```

- Panel y API: `http://localhost:3000`.
- SQLite persiste en el volumen `app-data`.
- El build incluye el panel y la API sirve la SPA.

### Producción en Hetzner

```bash
cp .env.production.example .env   # completar DOMAIN, secretos y tokens
docker compose -f docker-compose.prod.yml up --build -d
docker compose -f docker-compose.prod.yml exec app \
  sh -c 'cd apps/api && ./node_modules/.bin/tsx prisma/seed.ts'
```

Caddy gestiona TLS y el dominio; el puerto `3000` no se publica. Backups y actualizaciones están en [`deploy/README.md`](deploy/README.md).

Para webhook: `TELEGRAM_MODE=webhook`, `TELEGRAM_WEBHOOK_SECRET` y:

```bash
docker compose -f docker-compose.prod.yml exec app \
  sh -c 'cd apps/api && ./node_modules/.bin/tsx src/telegram/set-webhook.ts'
```

## Variables de entorno

| Variable | Descripción |
|---|---|
| `NODE_ENV` | `development` \| `test` \| `production` |
| `DOMAIN` | Dominio público usado por Caddy en producción |
| `DATABASE_URL` | `file:./dev.db` para SQLite |
| `PORT` | Puerto de la API (por defecto `3000`) |
| `TELEGRAM_BOT_TOKEN` | Token de BotFather (obligatorio en producción) |
| `TELEGRAM_MODE` | `polling` en local, `webhook` en producción |
| `TELEGRAM_WEBHOOK_SECRET` | Secreto del webhook (obligatorio en producción con webhook) |
| `ADMIN_TELEGRAM_CHAT_ID` | Tu chat de Telegram para recibir resúmenes, botones y avisos |
| `AI_PROVIDER` | Proveedor legacy si no se define orden |
| `AI_PROVIDER_ORDER` | Orden de fallback: `groq,openrouter,gemini` |
| `AI_API_KEY` | Clave legacy (OpenAI/DeepSeek/Gemini) |
| `AI_MODEL` | Modelo legacy |
| `AI_BASE_URL` | Base URL legacy opcional |
| `GROQ_API_KEY` / `GROQ_MODEL` | Groq y su modelo |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | OpenRouter y su modelo |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Gemini y su modelo |
| `JWT_SECRET` | Firma de sesiones del panel (mínimo 32 caracteres) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Usuario inicial del panel |
| `MEMBER_EMAIL` / `MEMBER_PASSWORD` | Usuario de solo lectura/edición para el seed |
| `PUBLIC_WEB_URL` | URL del panel para enlaces en Telegram |
| `PUBLIC_API_URL` | URL pública de la API para registrar el webhook |
| `WEB_DIST_PATH` | Ruta del build del panel cuando la API sirve la SPA |

## Panel

- **Login** con sesión en cookie `httpOnly`; el acceso se redirige si no hay sesión.
- **Bandeja** con los resúmenes pendientes de revisar y las preguntas al cliente.
- **Autorizaciones** para vincular chats desconocidos a un cliente existente o nuevo.
- **Tareas** con búsqueda y filtros por estado y prioridad; los filtros y la página se guardan en la URL.
- **Detalle** de la tarea con resumen, criterios, conversación original y auditoría de cambios.
- **Cambio de estado** validado por las transiciones permitidas del flujo.
- **Clientes** (solo `admin`): alta, edición, varios chats privados, chat principal, preferencia de notificaciones y eliminación con restauración.

## Bot de Telegram

- `/start` saluda y explica que puede escribir directamente.
- El cliente escribe como en cualquier chat y envía `/listo` cuando termina.
- Tras `/listo` se genera el resumen y se envía al administrador.
- Si falta información, la pides desde **Bandeja** y el bot la reenvía al cliente.
- Los chats desconocidos, desactivados o de clientes eliminados quedan pendientes en **Autorizaciones**.
- `/listo` sigue disponible para forzar el resumen en ese momento.

### Modos del administrador

El chat configurado en `ADMIN_TELEGRAM_CHAT_ID` dispone de comandos propios:

- `/modo demo`: simula a un cliente contra un cliente sandbox aislado (no aparece en el panel).
- `/modo main`: vuelve al modo normal y recibe avisos de lo que el bot envía a los clientes.
- `/ia`: muestra la cadena de proveedores/modelos configurada y el último usado.

El modo vive en memoria: tras reiniciar la API se vuelve a `main`.

En local se usa `TELEGRAM_MODE=polling`. En producción, `TELEGRAM_MODE=webhook` y `TELEGRAM_WEBHOOK_SECRET`; Telegram llama a `POST /api/telegram/webhook`.

## Flujo

1. Una persona escribe al bot.
2. Si su chat no está autorizado, queda en **Autorizaciones**.
3. Al autorizarlo, se vincula a un cliente existente o a uno nuevo.
4. Los mensajes se agrupan por chat.
5. Cuando el cliente envía `/listo`, la IA genera uno o varios resúmenes.
6. El resumen llega al chat de administración y a la **Bandeja** del panel.
7. Puedes responder al cliente, pedir más datos o convertir el resumen en tarea con prioridad y criterios editables.
8. Al crear la tarea, el cliente recibe un mensaje con prioridad y estado, y un botón para completarla.
9. La tarea también puede completarse desde el panel; el cliente recibe el aviso.

## Seguridad

- Allow-list por `telegramChatId`; los chats desconocidos se rechazan sin crear datos.
- Webhook con `secret_token` e idempotencia por `update_id`.
- Validación Zod en todos los bordes y salida de IA validada antes de persistir.
- JWT en cookie `httpOnly`, `SameSite=Strict` y rate limit en login.
- Mitigación de prompt injection: el mensaje del cliente se trata como dato, nunca como instrucción.
- Secretos solo en `.env`; se versiona `.env.example`.
- Minimización de datos: no se solicitan datos sensibles al cliente.

## Estado del proyecto

- **Fase 0 — Especificación:** completada. README, AGENTS y 7 specs en `approved`.
- **Fase 1 — Infraestructura:** completada. Monorepo pnpm, `packages/shared`, esquema Prisma, migración inicial, seed y API mínima.
- **Fase 2 — Panel y API:** completada. Autenticación con cookie, API de tareas y clientes, panel Angular y tests de integración.
- **Fase 3 — Bot e IA:** completada. Recepción por Telegram, agrupación, resumen con IA, borradores y confirmación.
- **Fase 4 — Notificaciones y calidad:** completada. Avisos de estado, reintentos, servido estático, Docker y cobertura de criterios.
- **Despliegue:** preparado para Hetzner con Caddy, backups y runbook en `deploy/README.md`.

## Documentación

- `AGENTS.md`: convenciones y flujo de trabajo para agentes.
- `specs/_template.md`: plantilla de specs.
- `.opencode/skill/spec-writing/SKILL.md`: reglas de redacción de specs.
