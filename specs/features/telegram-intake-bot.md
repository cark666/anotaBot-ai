---
id: FEAT-001
title: Recepción y confirmación de peticiones por Telegram
status: implemented
created: 2026-10-22
updated: 2026-10-22
owner: equipo
---

## Resumen

Recibir los mensajes de un cliente por Telegram —desde uno o varios chats privados—, agruparlos en conversaciones y convertirlos en tareas solo después de que el cliente confirme el resumen propuesto.

## Contexto

Los cambios de una web se piden por chat y se dispersan entre mensajes. El bot debe capturar esa conversación sin obligar al cliente a rellenar formularios, pero sin crear tareas a partir de interpretaciones no confirmadas.

## Criterios de aceptación

- [ ] AC-1: Dado un chat autorizado, cuando el cliente envía un mensaje de texto, entonces el mensaje se persiste y el bot acusa recibo.
- [ ] AC-2: Dado un chat con mensajes, cuando el cliente envía `/listo`, entonces se genera un resumen pendiente de revisión y se notifica al administrador.
- [ ] AC-3: Dado un resumen pendiente, cuando el administrador lo confirma, entonces se crea la tarea vinculada al cliente, sin que el cliente tenga que confirmar nada.
- [ ] AC-4: Dado un resumen pendiente, cuando el administrador lo descarta, entonces no se crea ninguna tarea y la conversación queda cerrada como descartada.
- [ ] AC-5: Dado un resumen pendiente, cuando el administrador escribe una pregunta, entonces el bot la envía al cliente y la respuesta regenera el resumen.
- [ ] AC-6: Dado un chat no autorizado, inactivo o de un cliente eliminado, cuando envía cualquier mensaje, entonces se crea o reactiva una solicitud de acceso y no se procesa con IA hasta que el administrador la autorice.
- [ ] AC-7: Dado un `update_id` ya procesado, cuando Telegram lo reenvía, entonces no se duplican mensajes, resúmenes ni tareas.
- [ ] AC-8: Dado un chat autorizado, cuando envía `/start`, entonces el bot informa de que puede escribir directamente y que no necesita comandos.
- [ ] AC-9: Dado un cliente con varios chats privados, cuando dos personas escriben, entonces cada chat mantiene su propia conversación, se guarda el autor de cada mensaje y las tareas quedan vinculadas al mismo cliente.
- [ ] AC-10: Dada una solicitud de acceso, cuando el administrador la vincula a un cliente existente o crea uno nuevo, entonces el chat queda autorizado y puede empezar a enviar peticiones.
- [ ] AC-11: Dado un mensaje de tarea creada, cuando el cliente pulsa el botón de completar, entonces la tarea pasa a `done`, se audita y se avisa al administrador.

## Casos de error

- CE-1: Si la API de Telegram falla al responder, el sistema debe registrar el error y reintentar sin perder el mensaje entrante.
- CE-2: Si un mensaje supera los 4000 caracteres, el sistema debe truncarlo, avisar al cliente y pedirle que resuma el resto.
- CE-3: Si el cliente envía audio, imagen o archivo, el sistema debe responder que solo se admite texto.
- CE-4: Si el resumen con IA falla, el sistema debe conservar la conversación, avisar de que lo reintentará y no crear la tarea.
- CE-5: Si el cliente envía `/listo` sin mensajes pendientes, el sistema debe indicar que no hay nada que procesar.
- CE-6: Si el cliente ha bloqueado el bot, el sistema debe detener los reenvíos, registrar el incidente y avisar al administrador.

## Fuera de alcance

- Adjuntos, audio, imágenes y transcripción.
- Grupos de Telegram y canales.
- Edición o borrado de mensajes ya enviados.
- Pagos o presupuestos dentro del bot.
- Onboarding automático de clientes: el alta la realiza un administrador.

## Dependencias

- FEAT-002 (resumen con IA).
- API-001 (creación de tareas).
- DATA-001 (modelo de datos).

## Documentación

### Uso

El cliente escribe al bot como en cualquier chat. No necesita comandos ni confirmar resúmenes: el equipo recibe el resumen en su bandeja y decide.

### Ejemplos

```
Cliente: Hola, quiero cambiar el banner de la home y que el formulario
         de contacto avise por email.
Bot:     He pasado tu petición al equipo.
Admin:   Recibe el resumen en Telegram/Bandeja y pulsa Crear tarea.
```

### Supuestos

- Cada chat autorizado pertenece a un único cliente.
- Un cliente puede tener varios chats privados, uno por persona.
- Cada chat agrupa su propia conversación; las tareas se consolidan por cliente.
- La ventana de agrupación por defecto es de 90 segundos y es configurable.
- El cliente dispone de un enlace al panel para seguir sus tareas.

## Testing

### Tipos de test

- Unitarios del buffer de conversación y de la máquina de estados del borrador.
- Integración del webhook con Telegram y la IA simulados.
- Integración de la creación de tareas contra SQLite temporal.

### Casos clave

- Agrupación por `/listo` y por inactividad.
- Confirmar, editar y descartar un borrador.
- Rechazo de chats no autorizados.
- Idempotencia de `update_id`.

### Casos de error

- Fallo de Telegram, fallo de IA, mensaje demasiado largo y contenido no textual.

### Consideraciones especiales

- Reloj inyectable para probar la inactividad sin esperas reales.
- Fixtures de mensajes en español con errores tipográficos.
