---
id: FEAT-005
title: Modos demo y main del chat de administrador
status: implemented
created: 2026-10-23
updated: 2026-10-23
owner: equipo
---

## Resumen

Permitir que el chat de Telegram del administrador funcione en dos modos: `demo`, para simular a un cliente contra un cliente sandbox aislado, y `main`, para recibir las notificaciones reales del bot y de los mensajes enviados a los clientes.

## Contexto

Probar el flujo completo de recepción, resumen con IA y confirmación requiere escribir desde una cuenta de cliente autorizada. El administrador necesita poder simularlo desde su propio chat sin contaminar la bandeja, las tareas ni las notificaciones de los clientes reales. Además, al depender de varios proveedores de IA con fallback, es necesario consultar qué proveedor y modelo se están usando.

## Criterios de aceptación

- [ ] AC-1: Dado el chat configurado en `ADMIN_TELEGRAM_CHAT_ID`, cuando el administrador envía `/modo demo`, entonces el bot activa el modo demo y responde confirmándolo.
- [ ] AC-2: Dado el modo demo activo, cuando el administrador escribe un mensaje de texto, entonces el mensaje se persiste en un cliente sandbox marcado como demo y el bot acusa recibo igual que a un cliente.
- [ ] AC-3: Dado el modo demo activo, cuando el administrador envía `/listo`, entonces se genera un borrador de resumen con IA para el cliente sandbox y se le notifica en el mismo chat con la etiqueta `DEMO`.
- [ ] AC-4: Dado el modo demo activo, cuando el administrador envía `/modo main`, entonces el bot vuelve al modo principal y deja de tratar sus mensajes como peticiones de cliente.
- [ ] AC-5: Dado el modo principal activo, cuando el bot envía un mensaje a un cliente real, entonces el administrador recibe una notificación con el destinatario y el contenido enviado.
- [ ] AC-6: Dado cualquier modo, cuando el administrador envía `/ia`, entonces el bot responde con la cadena de proveedores y modelos configurados y con el proveedor y modelo usados en el último resumen.
- [ ] AC-7: Dado el cliente sandbox, cuando se listan clientes, borradores o tareas en el panel, entonces el cliente demo y sus registros no aparecen entre los datos reales.
- [ ] AC-8: Dado que el administrador vuelve a entrar en modo demo, cuando envía `/modo demo` de nuevo, entonces la conversación anterior se cierra y se empieza una limpia.

## Casos de error

- CE-1: Si el administrador envía un comando desconocido, el sistema debe responder con la lista de comandos disponibles sin salir del modo actual.
- CE-2: Si el administrador envía contenido no textual, el sistema debe indicar que solo se admite texto.
- CE-3: Si la información de IA no está disponible, `/ia` debe responder que no puede consultarse en ese momento.
- CE-4: Si el chat del administrador ya está vinculado a un cliente real, el sistema debe rechazar la entrada en modo demo y explicar el conflicto.
- CE-5: Si la notificación de un mensaje enviado falla, el envío al cliente debe completarse igualmente y el error debe registrarse.

## Fuera de alcance

- Varios administradores simultáneos con modos independientes.
- Persistencia del modo tras reiniciar la API: al arrancar se vuelve a `main`.
- Simulación de adjuntos, audio o imágenes.
- Panel web para cambiar de modo o consultar la IA.
- Notificaciones del modo demo hacia el canal principal.

## Dependencias

- FEAT-001 (recepción por Telegram).
- FEAT-002 (resumen con IA y fallback de proveedores).
- DATA-001 (modelo de datos).

## Documentación

### Uso

```
/modo demo   # entra en demo y reinicia la conversación de prueba
/modo main   # vuelve a las notificaciones reales
/ia          # muestra la IA configurada y la última usada
/listo       # en demo, genera el resumen como lo haría un cliente
```

### Supuestos

- El cliente sandbox se crea la primera vez con el nombre `Cliente demo`.
- El modo vive en memoria; un reinicio vuelve a `main`.
- En modo `main`, cualquier texto que no sea comando responde con la ayuda.

## Testing

- Unitarios: comandos de modo, creación del cliente sandbox y formato del estado de IA.
- Integración: flujo demo completo con Telegram, IA y bandeja simulados.
- Integración: exclusión del cliente demo en listados del panel.
