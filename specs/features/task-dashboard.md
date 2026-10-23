---
id: FEAT-003
title: Panel web de gestión de tareas
status: implemented
created: 2026-10-22
updated: 2026-10-22
owner: equipo
---

## Resumen

Panel Angular para que el mantenedor revise resúmenes en una bandeja, consulte y edite tareas, autorice contactos y gestione los clientes.

## Contexto

El bot crea tareas, pero hace falta una vista operativa para priorizarlas y seguir su avance. El panel es de uso interno; los clientes solo interactúan por Telegram.

## Criterios de aceptación

- [ ] AC-1: Dado un usuario sin sesión, cuando abre cualquier ruta del panel, entonces se le redirige al login.
- [ ] AC-2: Dado un usuario autenticado, cuando entra en tareas, entonces ve un listado paginado con título, cliente, estado, prioridad, categoría y fecha.
- [ ] AC-3: Dado un listado de tareas, cuando aplica filtros de cliente, estado, prioridad o texto, entonces el listado se actualiza y los filtros quedan reflejados en la URL.
- [ ] AC-4: Dado un usuario autenticado, cuando abre una tarea, entonces ve el resumen, los criterios, los mensajes de origen y su historial de cambios.
- [ ] AC-5: Dado un usuario autenticado, cuando cambia el estado de una tarea, entonces el cambio se persiste y queda auditado.
- [ ] AC-6: Dado un usuario autenticado, cuando crea una tarea manual, entonces se valida el formulario y la tarea aparece en el listado con origen `manual`.
- [ ] AC-7: Dado un usuario autenticado con rol `admin`, cuando gestiona clientes, entonces puede crear y editar el cliente, añadir varios chats privados, marcar uno como principal y eliminarlo con opción de restaurarlo.
- [ ] AC-8: Dado un listado vacío o un error de red, cuando carga la vista, entonces se muestra un estado vacío o un mensaje de error con opción de reintentar.
- [ ] AC-9: Dado un usuario autenticado, cuando cierra sesión, entonces la cookie se elimina y vuelve al login.
- [ ] AC-10: Dado un cliente con varios chats, cuando se abre la gestión de chats, entonces se muestra la etiqueta, el identificador, el estado y cuál es el principal.
- [ ] AC-11: Dado un resumen pendiente, cuando el usuario abre la Bandeja, entonces puede responder al cliente, editar prioridad/criterios y convertir el resumen en tarea o descartarlo.
- [ ] AC-12: Dada una solicitud de contacto pendiente, cuando el usuario abre Autorizaciones, entonces puede vincularla a un cliente existente, crear un cliente nuevo o rechazarla.
- [ ] AC-13: Dado un cliente eliminado, cuando se activa “Mostrar eliminados”, entonces aparece con opción de restaurarlo sin perder sus tareas.

## Casos de error

- CE-1: Si la sesión expira durante una acción, el sistema debe redirigir al login conservando la intención cuando sea posible.
- CE-2: Si la API devuelve un error de validación, el sistema debe mostrar los campos afectados sin perder lo introducido.
- CE-3: Si la API no responde, el sistema debe mostrar un error no bloqueante y permitir reintentar.
- CE-4: Si el usuario intenta una acción no permitida por su rol, el sistema debe ocultar o deshabilitar la acción y la API debe responder `403`.

## Fuera de alcance

- Vista para clientes finales.
- Tablero kanban con arrastrar y soltar.
- Actualizaciones en tiempo real por WebSocket.
- Exportación a CSV/PDF.
- Gestión de usuarios y roles más allá de `admin` y `member`.
- Adjuntos o comentarios internos.

## Dependencias

- API-001 (tareas y clientes).
- API-002 (autenticación).
- DATA-001 (modelo de datos).

## Documentación

### Uso

El mantenedor inicia sesión, revisa las tareas nuevas, ajusta prioridad y estado, y abre el detalle para ver el contexto original del cliente.

### Ejemplos

```
Login → /tasks
Filtro: status=todo&priority=high
Detalle → cambiar estado a in_progress → evento auditado
```

### Supuestos

- El panel es responsivo y funciona en escritorio y tableta.
- La UI está en español.
- El rol inicial es `admin`; `member` puede ver y editar tareas, pero no gestionar clientes.

## Testing

### Tipos de test

- Unitarios de servicios, guards e interceptores.
- Componentes con TestBed para listado, filtros y formulario.
- Integración de la API con SQLite temporal.

### Casos clave

- Redirección sin sesión.
- Filtros reflejados en la URL.
- Cambio de estado y refresco del listado.
- Estado vacío y error de red.

### Casos de error

- Sesión expirada, validación fallida y permisos insuficientes.

### Consideraciones especiales

- Datos de prueba con varios clientes y estados.
- Revisar accesibilidad por teclado y contraste.
