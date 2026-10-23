---
id: FEAT-002
title: Resumen estructurado de peticiones con IA
status: implemented
created: 2026-10-22
updated: 2026-10-22
owner: equipo
---

## Resumen

Transformar una conversación de Telegram en uno o varios borradores de tarea estructurados, validados y en español, usando un proveedor de IA intercambiable.

## Contexto

El cliente escribe de forma libre y desordenada. El sistema necesita una salida predecible para poder mostrarla, confirmarla y persistirla sin reinterpretaciones manuales.

## Criterios de aceptación

- [ ] AC-1: Dada una conversación, cuando se solicita el resumen, entonces se obtiene un JSON válido con `title` (máximo 80 caracteres), `summary` (máximo 500), entre 1 y 5 `criteria`, `priority`, `category` y `missingInfo`.
- [ ] AC-2: Dado un texto con dos o más peticiones independientes, cuando se resume, entonces se generan borradores separados, uno por petición.
- [ ] AC-3: Dado un borrador con información insuficiente, cuando se genera, entonces las dudas se incluyen en `missingInfo` y el administrador decide si pregunta al cliente; no se crea la tarea hasta que él la confirme.
- [ ] AC-4: Dado un mensaje con instrucciones dirigidas al modelo, cuando se procesa, entonces se trata como contenido del cliente y no altera el formato, las reglas ni el idioma de salida.
- [ ] AC-5: Dado un proveedor configurado por entorno, cuando se ejecuta el resumen, entonces se usa ese proveedor y modelo sin cambios en el dominio.
- [ ] AC-6: Dado un cliente que escribe en español, cuando se genera el borrador, entonces el título, el resumen y los criterios están en español.
- [ ] AC-7: Dada una salida que no cumple el esquema, cuando falla la validación, entonces se reintenta una única vez con una petición de reparación; si vuelve a fallar, no se crea borrador.
- [ ] AC-8: Dado que el proveedor supera el tiempo máximo de 20 segundos, cuando se agota el plazo, entonces se aborta la llamada y se devuelve un error controlado.

## Casos de error

- CE-1: Si el proveedor rechaza la clave de API, el sistema debe registrar el fallo y avisar al administrador sin exponer la clave.
- CE-2: Si el proveedor devuelve una respuesta vacía o no parseable, el sistema debe aplicar AC-7 y notificar el fallo al cliente.
- CE-3: Si la conversación supera el límite de entrada, el sistema debe truncarla por el principio conservando los mensajes más recientes y anotarlo en el registro.
- CE-4: Si el proveedor limita la frecuencia, el sistema debe reintentar una vez con espera y, si persiste, devolver error controlado.
- CE-5: Si faltan prioridad o categoría, el sistema debe asignar `medium` y `other`, marcarlo como dato inferido y pedir confirmación al cliente.

## Fuera de alcance

- Entrenamiento o fine-tuning de modelos.
- Embeddings, RAG o búsqueda semántica.
- Detección de idiomas distinta del español.
- Panel de costes o tokens por cliente.
- Traducción automática de las peticiones.

## Dependencias

- DATA-001 (persistencia de borradores y mensajes).
- FEAT-001 (conversación de origen).

## Documentación

### Uso

El caso de uso recibe el texto consolidado de la conversación y devuelve una lista de borradores validados. El adaptador concreto se elige con `AI_PROVIDER`, `AI_MODEL` y `AI_API_KEY`.

### Ejemplos

```json
{
  "title": "Cambiar el banner de la home",
  "summary": "Sustituir la imagen actual del banner por la nueva creatividad.",
  "criteria": ["El banner muestra la nueva imagen en escritorio y móvil"],
  "priority": "medium",
  "category": "contenido",
  "missingInfo": []
}
```

### Supuestos

- DeepSeek es el proveedor por defecto; OpenAI y Gemini usan el mismo contrato.
- La temperatura es baja para favorecer salidas estables.
- El formato de salida se define con JSON Schema y se valida con Zod.
- El contenido del cliente se delimita explícitamente en el prompt.

## Testing

### Tipos de test

- Unitarios del adaptador con respuestas simuladas de cada proveedor.
- Unitarios de validación, reparación y división de peticiones.
- Integración del caso de uso con repositorios simulados.

### Casos clave

- Salida válida, salida inválida reparable y salida inválida definitiva.
- Dos peticiones en un mismo mensaje.
- Prompt injection y texto fuera de tema.
- Timeout y error de autenticación.

### Casos de error

- Respuestas truncadas, JSON con campos extra, prioridad desconocida y entrada vacía.

### Consideraciones especiales

- No se llaman proveedores reales en tests; se usan fixtures versionados.
- Los errores del proveedor se normalizan a un tipo propio del dominio.
