---
id: FEAT-004
title: Notificaciones de estado al cliente por Telegram
status: implemented
created: 2026-10-22
updated: 2026-10-22
owner: equipo
---

## Resumen

Avisar al cliente por Telegram cuando cambia el estado de una de sus tareas, respetando su preferencia y sin bloquear la operación del panel.

## Contexto

El cliente necesita saber que su petición avanza sin preguntar constantemente. Las notificaciones deben ser relevantes: solo cambios de estado, no ediciones internas.

## Criterios de aceptación

- [ ] AC-1: Dado un cliente con notificaciones activas y un chat principal, cuando una tarea suya cambia de estado, entonces recibe un mensaje en ese chat con el título y el nuevo estado, sin enlaces al panel privado.
- [ ] AC-2: Dado un cliente con notificaciones desactivadas, cuando cambia el estado de una tarea suya, entonces no recibe ningún mensaje.
- [ ] AC-3: Dado un cliente con notificaciones activas, cuando se edita el título o la descripción sin cambiar el estado, entonces no recibe notificación.
- [ ] AC-4: Dado un fallo al enviar la notificación, cuando la API de Telegram responde con error, entonces el cambio de estado se mantiene y el fallo queda registrado.
- [ ] AC-5: Dado un fallo transitorio, cuando se reintenta una vez tras 30 segundos y funciona, entonces el cliente recibe una única notificación.
- [ ] AC-6: Dado un cliente que ha bloqueado el bot, cuando se intenta notificar, entonces se desactivan sus notificaciones y se avisa al administrador.
- [ ] AC-7: Dado un cliente con varios cambios seguidos, cuando se supera una notificación por minuto, entonces las siguientes se agrupan en un único mensaje resumen.

## Casos de error

- CE-1: Si Telegram devuelve `429`, el sistema debe respetar `retry_after` y no reintentar antes.
- CE-2: Si el cliente no tiene ningún chat activo, el sistema debe omitir el envío y registrar el motivo.
- CE-3: Si la plantilla de notificación falla al renderizar, el sistema debe enviar un texto genérico y registrar el incidente.
- CE-4: Si el cambio de estado se revierte, el sistema no debe enviar la notificación pendiente.

## Fuera de alcance

- Notificaciones por email, SMS o push web.
- Preferencias por tipo de evento más allá de activar o desactivar.
- Programación de recordatorios o resúmenes diarios.
- Mensajes salientes iniciados manualmente desde el panel.

## Dependencias

- FEAT-003 (cambio de estado desde el panel).
- API-001 (tareas y clientes).
- API-002 (autenticación de la acción).
- DATA-001 (auditoría y preferencias).

## Documentación

### Uso

El administrador activa o desactiva las notificaciones por cliente. Cada cambio de estado desde el panel dispara el aviso de forma asíncrona.

### Ejemplos

```
Tarea #42 → estado: in_progress
Bot: "Tu petición «Cambiar el banner de la home» está en progreso."
```

### Supuestos

- El envío es asíncrono y no bloquea la respuesta del panel.
- Los avisos se envían en español.
- El panel es privado; las notificaciones al cliente no incluyen enlaces.

## Testing

### Tipos de test

- Unitarios del compositor de mensajes y de la política de agrupación.
- Integración del evento de cambio de estado con Telegram simulado.
- Integración de reintentos y errores `429`/`403`.

### Casos clave

- Notificación activa y desactivada.
- Edición sin cambio de estado.
- Reintento único y agrupación por minuto.
- Cliente que bloquea el bot.

### Casos de error

- `429`, `403`, chat inexistente y fallo de renderizado.

### Consideraciones especiales

- Reloj inyectable para probar la ventana de un minuto.
- No usar llamadas reales a Telegram en tests.
