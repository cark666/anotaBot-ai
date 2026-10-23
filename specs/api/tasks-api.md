---
id: API-001
title: API de tareas, clientes y webhook de Telegram
status: implemented
created: 2026-10-22
updated: 2026-10-22
owner: equipo
---

## Resumen

Contrato HTTP para que el panel Angular gestione tareas y clientes, y para que Telegram entregue actualizaciones al bot.

## Contexto

El panel y el bot comparten el mismo backend. La API debe ser pequeña, tipada, validada y con errores estables para que el frontend no dependa de detalles internos.

## Criterios de aceptación

- [ ] AC-1: Dado un cliente HTTP sin sesión, cuando llama a cualquier endpoint bajo `/api` salvo `/health`, `/api/auth/*` y el webhook, entonces recibe `401`.
- [ ] AC-2: Dado un usuario autenticado, cuando solicita `GET /api/tasks`, entonces recibe una página de 20 tareas por defecto (máximo 100) ordenadas por `updatedAt` descendente y puede filtrar por `clientId`, `status`, `priority` y `q`.
- [ ] AC-3: Dado un usuario autenticado, cuando envía `POST /api/tasks` con datos válidos, entonces se crea la tarea con origen `manual`, se registra un evento `created` y se responde `201`.
- [ ] AC-4: Dado un usuario autenticado, cuando solicita `GET /api/tasks/:id`, entonces recibe la tarea con sus criterios, mensajes de origen y eventos de auditoría.
- [ ] AC-5: Dado un usuario autenticado, cuando actualiza una tarea con `PATCH /api/tasks/:id`, entonces se validan los campos, se aplican las transiciones de estado permitidas y se registra un evento por cada cambio.
- [ ] AC-6: Dado un usuario autenticado, cuando consulta clientes con `GET /api/clients`, entonces recibe cada cliente con sus chats; al crear o modificar clientes y chats se validan nombre, `telegramChatId` único, etiqueta, chat principal y preferencia de notificaciones.
- [ ] AC-7: Dado un webhook de Telegram, cuando llega con el secreto correcto, entonces se procesa de forma idempotente por `update_id` y se responde `200` en menos de 5 segundos.
- [ ] AC-8: Dado cualquier error, cuando la API responde, entonces usa la forma `{ "error": { "code": string, "message": string, "details"?: unknown } }` sin exponer trazas ni datos internos.
- [ ] AC-9: Dado un payload mayor de 32 KB, cuando llega a cualquier endpoint, entonces se responde `413`.
- [ ] AC-10: Dado un usuario con rol `member`, cuando intenta crear o modificar clientes, entonces recibe `403`.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado del servicio (público) |
| GET | `/api/tasks` | Listado paginado con filtros |
| POST | `/api/tasks` | Crear tarea manual |
| GET | `/api/tasks/:id` | Detalle con contexto y auditoría |
| PATCH | `/api/tasks/:id` | Editar campos y estado |
| GET | `/api/clients` | Listar clientes con sus chats (admin o member) |
| POST | `/api/clients` | Crear cliente y primer chat (admin) |
| PATCH | `/api/clients/:id` | Editar datos del cliente (admin) |
| POST | `/api/clients/:id/chats` | Añadir un chat privado (admin) |
| PATCH | `/api/clients/:id/chats/:chatId` | Editar chat, hacerlo principal o desactivarlo (admin) |
| DELETE | `/api/clients/:id` | Eliminar lógicamente un cliente y desactivar sus chats (admin) |
| POST | `/api/clients/:id/restore` | Restaurar un cliente eliminado (admin) |
| GET | `/api/inbox` | Resúmenes pendientes de revisar (admin) |
| POST | `/api/inbox/:id/confirm` | Crear la tarea desde un resumen (admin) |
| POST | `/api/inbox/:id/discard` | Descartar un resumen (admin) |
| POST | `/api/inbox/:id/ask` | Enviar una pregunta al cliente (admin) |
| GET | `/api/contact-requests` | Solicitudes de acceso pendientes (admin) |
| POST | `/api/contact-requests/:id/approve` | Autorizar un chat y vincularlo a cliente (admin) |
| POST | `/api/contact-requests/:id/reject` | Rechazar una solicitud (admin) |
| POST | `/api/telegram/webhook` | Entrada de Telegram (secreto) |

### Transiciones de estado permitidas

```
backlog → todo | cancelled
todo → in_progress | cancelled
in_progress → done | cancelled
done → todo
cancelled → todo
```

Cualquier otra transición responde `409`.

## Casos de error

- CE-1: Si falta un campo obligatorio o tiene un tipo incorrecto, la API debe responder `400` con los campos afectados.
- CE-2: Si la tarea o el cliente no existe, la API debe responder `404` sin revelar si el recurso pertenece a otro ámbito.
- CE-3: Si se intenta un cambio de estado no permitido, la API debe responder `409` con el estado actual.
- CE-4: Si se registra un `telegramChatId` duplicado, la API debe responder `409`.
- CE-5: Si el webhook llega sin el secreto o con uno inválido, la API debe responder `401` y no procesar el update.
- CE-6: Si la base de datos está bloqueada, la API debe reintentar hasta tres veces y, si persiste, responder `503`.
- CE-7: Si se supera el rate limit, la API debe responder `429` con `Retry-After`.

## Fuera de alcance

- Versionado de API (`/v2`) y clientes públicos.
- GraphQL, WebSockets o Server-Sent Events.
- Borrado físico de tareas o clientes.
- Importación/exportación masiva.
- Adjuntos y subida de archivos.
- Endpoints para que el cliente final consulte sus tareas.

## Dependencias

- API-002 (autenticación y roles).
- DATA-001 (modelo de datos).
- FEAT-001 (procesamiento del webhook).

## Documentación

### Uso

El panel consume `/api/*` con cookie de sesión. Telegram consume el webhook con el header `X-Telegram-Bot-Api-Secret-Token`.

### Ejemplos

```http
GET /api/tasks?status=todo&priority=high&page=1
Cookie: session=...

200 OK
{
  "items": [{ "id": "tsk_01", "title": "Cambiar banner", "status": "todo", "priority": "high" }],
  "page": 1,
  "pageSize": 20,
  "total": 1
}
```

### Supuestos

- Fechas en ISO 8601 UTC.
- `page` empieza en 1; `pageSize` por defecto 20 y máximo 100.
- Los identificadores son opacos y no secuenciales.
- La API y el bot comparten proceso y configuración.

## Testing

### Tipos de test

- Integración de cada endpoint con SQLite temporal y sesión simulada.
- Unitarios de validación y transiciones de estado.
- Integración del webhook con firma, idempotencia y errores.

### Casos clave

- Listado con filtros y paginación.
- Creación manual y detalle con auditoría.
- Transición válida e inválida.
- Duplicado de chat y rol insuficiente.
- Webhook sin secreto y update repetido.

### Casos de error

- `400`, `401`, `403`, `404`, `409`, `413`, `429`, `503`.

### Consideraciones especiales

- Reloj fijo en tests.
- Semilla con dos clientes, un admin y un member.
