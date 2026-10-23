---
id: DATA-001
title: Modelo de datos
status: implemented
created: 2026-10-22
updated: 2026-10-22
owner: equipo
---

## Resumen

Entidades y reglas de persistencia para clientes, conversaciones, borradores, tareas, usuarios y auditoría, sobre SQLite con Prisma.

## Contexto

El bot y el panel necesitan una única fuente de verdad trazable: qué dijo el cliente, qué resumió la IA, qué se confirmó y quién cambió cada estado.

## Entidades

### User

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `email` | string | único, minúsculas |
| `passwordHash` | string | argon2id |
| `role` | enum | `admin` \| `member` |
| `active` | boolean | por defecto `true` |
| `createdAt` / `updatedAt` | datetime | UTC |

### Client

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `name` | string | 1–80 caracteres |
| `company` | string? | máximo 80 |
| `timezone` | string | IANA, por defecto `Europe/Madrid` |
| `notificationsEnabled` | boolean | por defecto `true` |
| `active` | boolean | por defecto `true` |
| `deletedAt` | datetime? | archivado lógico; oculta el cliente sin borrar tareas |
| `createdAt` / `updatedAt` | datetime | UTC |
| `chats` | TelegramChat[] | uno o varios chats privados |

### TelegramChat

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `clientId` | string | FK → Client, `CASCADE` |
| `telegramChatId` | string | único, numérico |
| `label` | string? | nombre de la persona, máximo 80 |
| `isPrimary` | boolean | chat de notificaciones; uno por cliente |
| `active` | boolean | por defecto `true` |
| `createdAt` / `updatedAt` | datetime | UTC |

### Conversation

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `clientId` | string | FK → Client |
| `chatId` | string? | FK lógica → TelegramChat |
| `status` | enum | `open` \| `awaiting_info` \| `awaiting_correction` \| `awaiting_confirmation` \| `closed` \| `discarded` |
| `startedAt` / `lastMessageAt` | datetime | UTC |
| `closedAt` | datetime? | requerido si está cerrada |

### Message

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `conversationId` | string | FK → Conversation |
| `chatId` | string? | FK lógica → TelegramChat |
| `authorTelegramId` | string? | autor en Telegram |
| `authorName` | string? | nombre visible |
| `authorUsername` | string? | usuario de Telegram |
| `telegramMessageId` | string? | único por chat |
| `direction` | enum | `inbound` \| `outbound` |
| `content` | string | máximo 4000, truncado en el borde |
| `aiModel` | string? | solo en mensajes generados |
| `tokensIn` / `tokensOut` | integer? | métricas opcionales |
| `createdAt` | datetime | UTC |

### TaskDraft

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `conversationId` | string | FK → Conversation |
| `clientId` | string | FK → Client |
| `payload` | text | JSON serializado, validado con Zod antes de guardar |
| `status` | enum | `pending` \| `confirmed` \| `discarded` \| `superseded` |
| `taskId` | string? | FK → Task, requerido si `confirmed` |
| `createdAt` / `updatedAt` | datetime | UTC |

### Task

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `clientId` | string | FK → Client, `RESTRICT` |
| `title` | string | 1–80 |
| `summary` | string | máximo 500 |
| `criteria` | text | JSON serializado con 1–5 strings |
| `status` | enum | `backlog` \| `todo` \| `in_progress` \| `done` \| `cancelled` |
| `priority` | enum | `low` \| `medium` \| `high` \| `urgent` |
| `category` | string | máximo 40, por defecto `other` |
| `source` | enum | `telegram` \| `manual` |
| `createdById` | string? | FK → User, solo tareas manuales |
| `createdAt` / `updatedAt` / `closedAt` | datetime | UTC |

### TaskEvent

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `taskId` | string | FK → Task |
| `type` | enum | `created` \| `edited` \| `status_changed` \| `notification_sent` \| `notification_failed` |
| `fromValue` / `toValue` | string? | valores antes y después |
| `actorType` | enum | `user` \| `bot` \| `system` |
| `actorId` | string? | FK → User cuando aplica |
| `metadata` | text? | JSON serializado |
| `createdAt` | datetime | UTC, inmutable |

### ProcessedUpdate

| Campo | Tipo | Regla |
|---|---|---|
| `updateId` | string | PK, identificador de Telegram |
| `processedAt` | datetime | UTC |

### ContactRequest

| Campo | Tipo | Regla |
|---|---|---|
| `id` | string | PK opaca |
| `telegramChatId` | string | único |
| `authorTelegramId` / `authorName` / `authorUsername` | string? | autor del primer contacto |
| `message` | string | último mensaje recibido |
| `status` | enum | `pending` \| `approved` \| `rejected` |
| `clientId` / `chatId` | string? | asignados al aprobar |
| `createdAt` / `updatedAt` / `resolvedAt` | datetime | UTC |

## Criterios de aceptación

- [ ] AC-1: Dado un chat de Telegram, cuando se vincula, entonces su `telegramChatId` es único y no vacío, y un cliente puede tener varios chats.
- [ ] AC-2: Dada una tarea, cuando se persiste, entonces tiene cliente existente, título no vacío, estado y prioridad dentro de los enums y `criteria` con 1–5 elementos.
- [ ] AC-3: Dado un borrador, cuando se guarda, entonces su `payload` cumple el esquema del resumen y la conversación puede tener varios borradores activos, uno por petición detectada.
- [ ] AC-4: Dada una creación o cambio de estado, cuando se guarda la tarea, entonces se inserta un `TaskEvent` en la misma transacción.
- [ ] AC-5: Dada una migración, cuando se aplica dos veces, entonces no produce cambios ni errores.
- [ ] AC-6: Dado un cliente con tareas, cuando se intenta borrar, entonces se archiva con `deletedAt`, se desactivan sus chats y conserva sus tareas e historial.
- [ ] AC-7: Dado un `updateId` repetido, cuando se intenta registrar de nuevo, entonces la restricción de unicidad lo impide.
- [ ] AC-8: Dadas dos escrituras concurrentes, cuando la base está bloqueada, entonces la capa de persistencia reintenta hasta tres veces con espera creciente.
- [ ] AC-9: Dado un cliente con varios chats, cuando llegan mensajes con el mismo `telegramMessageId` por chats distintos, entonces se almacenan como mensajes separados con su autor y conversación.
- [ ] AC-10: Dado un cliente archivado, cuando se restaura, entonces `deletedAt` vuelve a nulo y sus chats se reactivan.

## Casos de error

- CE-1: Si se duplica `telegramChatId`, el sistema debe devolver un conflicto y no crear el chat.
- CE-2: Si falta una FK obligatoria, el sistema debe rechazar la escritura y registrar el intento.
- CE-3: Si llega un estado o prioridad fuera del enum, el sistema debe rechazarlo antes de llegar a la base.
- CE-4: Si se intenta modificar un `TaskEvent`, el sistema debe impedirlo a nivel de aplicación.
- CE-5: Si el JSON de `payload` o `criteria` no es válido, el sistema debe rechazar la fila.

## Fuera de alcance

- Adjuntos, binarios o almacenamiento de archivos.
- Multi-organización o aislamiento por tenant.
- Particionado, réplicas de lectura o sharding.
- Cifrado a nivel de columna (se delega en disco y secretos).
- Purga automática de mensajes; la retención se define pero el job queda para otra fase.
- Borrado físico de tareas, clientes o usuarios.

## Dependencias

- Ninguna. Es la base de FEAT-001, FEAT-002, FEAT-003, FEAT-004, API-001 y API-002.

## Documentación

### Uso

Prisma es la única vía de acceso. Las consultas se encapsulan en repositorios y los JSON se (de)serializan con Zod en los bordes del repositorio.

### Ejemplos

```
Client 1 ──< TelegramChat 1 ──< Conversation 1 ──< Message
   │                              │
   │                              └──< TaskDraft ──> Task ──< TaskEvent
   └──────────────────────────────────────────────────┘
```

### Supuestos

- SQLite en un único archivo con modo WAL.
- SQLite no soporta enums nativos: se almacenan como `TEXT` y se validan con Zod antes de escribir.
- Un cliente puede tener varios chats privados; cada chat mantiene su propia conversación y un chat principal recibe las notificaciones.
- Fechas almacenadas en UTC y formateadas en la zona del cliente solo al mostrar.
- La retención de mensajes es de 12 meses, configurable por entorno.
- Los identificadores se generan en la aplicación (ULID o UUID v4); el seed usa IDs fijos legibles.

## Testing

### Tipos de test

- Integración de repositorios sobre SQLite temporal con migraciones reales.
- Tests de restricciones únicas, FKs y enums.
- Tests de transacciones de tarea + evento.

### Casos clave

- Unicidad de chat y de `updateId`.
- Borrado restringido de cliente con tareas.
- Un solo borrador `pending` por conversación.
- Reintento ante base bloqueada.

### Casos de error

- Duplicados, FKs inválidas, enums desconocidos y JSON corrupto.

### Consideraciones especiales

- Cada test usa su propio archivo temporal y lo elimina al terminar.
- Semilla reproducible con dos clientes, cinco tareas y un usuario por rol.
